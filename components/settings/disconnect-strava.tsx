"use client";

import { useState } from "react";
import { LogOut } from "lucide-react";

/**
 * Disconnecting deletes the whole account, so the first click only explains
 * that; nothing is sent until the second button is pressed.
 */
export function DisconnectStrava() {
  const [isConfirming, setIsConfirming] = useState(false);

  if (!isConfirming) {
    return (
      <button
        className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-app-red/12 px-5 text-sm font-bold text-app-red transition hover:bg-app-red hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cds-focus"
        onClick={() => setIsConfirming(true)}
        type="button"
      >
        <LogOut className="size-4" aria-hidden="true" />
        Disconnect Strava
      </button>
    );
  }

  return (
    <form
      action="/api/strava/disconnect"
      aria-describedby="disconnect-warning"
      aria-labelledby="disconnect-title"
      className="mt-4 rounded-[18px] border border-app-red/20 bg-app-red/10 p-4"
      method="post"
      role="group"
    >
      <p className="text-base font-bold text-white" id="disconnect-title">
        Delete your CarbUp account?
      </p>
      <p className="mt-1 text-sm text-cds-text-secondary" id="disconnect-warning">
        Disconnecting permanently deletes your food diary, saved meals, custom foods, synced
        activities and settings. This can&apos;t be undone. Your activities on Strava aren&apos;t
        affected.
      </p>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <button
          autoFocus
          className="inline-flex min-h-11 items-center justify-center rounded-full border border-white/10 px-4 text-sm font-bold text-white transition hover:bg-cds-layer-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cds-focus"
          onClick={() => setIsConfirming(false)}
          type="button"
        >
          Keep my account
        </button>
        <button
          className="inline-flex min-h-11 items-center justify-center rounded-full bg-app-red px-4 text-sm font-bold text-white transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cds-focus"
          type="submit"
        >
          Disconnect and delete
        </button>
      </div>
    </form>
  );
}
