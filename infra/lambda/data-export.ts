import { randomUUID } from "node:crypto";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { verifyExportToken, type ExportKind } from "@/lib/export-token";
import { loadParameters } from "./config";

/**
 * GET /export?token=… (API Gateway). The website signs the token for a
 * signed-in user; this checks it, writes that user's CSV to S3 and redirects
 * to a download link that works for 15 minutes. The bucket deletes files
 * after a day.
 */

export const DOWNLOAD_LINK_SECONDS = 15 * 60;

type Deps = {
  loadParameters: () => Promise<unknown>;
  buildCsv: (userId: string, kind: ExportKind) => Promise<{ csv: string; fileName: string }>;
  upload: (key: string, csv: string, fileName: string) => Promise<string>;
};

let s3: S3Client | undefined;

const defaultDeps: Deps = {
  loadParameters: () => loadParameters(),
  // Imported after loadParameters so Prisma sees DATABASE_URL.
  buildCsv: async (userId, kind) => {
    const { buildExportCsv, exportFileName } = await import("@/lib/data-export");
    return { csv: await buildExportCsv(userId, kind), fileName: exportFileName(kind) };
  },
  upload: async (key, csv, fileName) => {
    s3 ??= new S3Client({});
    const Bucket = process.env.EXPORT_BUCKET;
    await s3.send(
      new PutObjectCommand({
        Bucket,
        Key: key,
        Body: csv,
        ContentType: "text/csv; charset=utf-8",
        ContentDisposition: `attachment; filename="${fileName}"`
      })
    );
    return getSignedUrl(s3, new GetObjectCommand({ Bucket, Key: key }), { expiresIn: DOWNLOAD_LINK_SECONDS });
  }
};

function page(statusCode: number, message: string): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    body: message
  };
}

export function createExportHandler(deps: Deps = defaultDeps) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
    await deps.loadParameters();

    const request = verifyExportToken(
      event.queryStringParameters?.token,
      process.env.EXPORT_SIGNING_SECRET ?? ""
    );

    if (!request) {
      console.log(JSON.stringify({ message: "export refused: bad or expired token" }));
      return page(403, "This download link has expired. Go back to CarbUp Settings and choose Export again.");
    }

    const { csv, fileName } = await deps.buildCsv(request.userId, request.kind);
    // A random folder per export, so keys can't be guessed or collide.
    const key = `exports/${request.userId}/${randomUUID()}/${fileName}`;
    const url = await deps.upload(key, csv, fileName);

    console.log(JSON.stringify({ message: "export ready", kind: request.kind, bytes: Buffer.byteLength(csv) }));

    return {
      statusCode: 302,
      headers: { location: url, "cache-control": "no-store", "referrer-policy": "no-referrer" },
      body: ""
    };
  };
}

export const handler = createExportHandler();
