import {
  InfoBlock,
  SettingsStaticPage
} from "@/components/settings/settings-static-page";
import { APP_VERSION } from "@/lib/app-meta";

export default function ChangelogPage() {
  return (
    <SettingsStaticPage
      eyebrow="Release notes"
      title="What's New"
      description={`You're on version ${APP_VERSION}.`}
    >
      <InfoBlock title="0.6.4 — Safer accounts and five fixes">
        <ul className="ml-4 list-disc space-y-1.5">
          <li>
            Disconnect Strava now asks first. It lists what will be deleted,
            and nothing happens until you confirm.
          </li>
          <li>
            Fixed: a problem with CarbUp&rsquo;s own connection to Strava could
            have been mistaken for you disconnecting, which deletes your
            account. Accounts are now kept when that happens.
          </li>
          <li>
            Fixed: when several workouts had the same name, such as
            &ldquo;Morning Ride&rdquo;, they all opened the newest one. Each
            now opens its own page. Old bookmarks to a workout no longer work,
            so open it again from Workouts.
          </li>
          <li>
            Fixed: Momentum on Trends compared part of a period with a full
            one, so steady training looked like a drop. It now compares your
            last 7 days with the 7 days before, and Weekly calories shows real
            weeks.
          </li>
          <li>
            Fixed: the barcode scanner&rsquo;s camera showed a black picture
            and never read a barcode.
          </li>
        </ul>
      </InfoBlock>

      <InfoBlock title="0.6.3 — Upkeep">
        <ul className="ml-4 list-disc space-y-1.5">
          <li>
            Security and maintenance updates under the hood. Nothing changes
            in how CarbUp looks or works.
          </li>
        </ul>
      </InfoBlock>

      <InfoBlock title="0.6.2 — Behind-the-scenes fix">
        <ul className="ml-4 list-disc space-y-1.5">
          <li>
            Fixed: updates to CarbUp&rsquo;s background services now go live
            automatically when they&rsquo;re released.
          </li>
        </ul>
      </InfoBlock>

      <InfoBlock title="0.6.1 — Faster background updates">
        <ul className="ml-4 list-disc space-y-1.5">
          <li>
            The services that bring in your Strava activities now run next to
            CarbUp&rsquo;s database, so new rides are saved a little sooner.
          </li>
        </ul>
      </InfoBlock>

      <InfoBlock title="0.6.0 — Nightly catch-up and data export">
        <ul className="ml-4 list-disc space-y-1.5">
          <li>
            Every night CarbUp double-checks your last three days on Strava and
            fills in anything that didn&rsquo;t come through, so a missed
            update is fixed by morning.
          </li>
          <li>
            Export your data: in Settings you can download your activities or
            your food log as a spreadsheet (CSV) file. The download link works
            for 15 minutes, and the file is deleted from our storage after a
            day.
          </li>
        </ul>
      </InfoBlock>

      <InfoBlock title="0.5.0 — Automatic Strava updates">
        <ul className="ml-4 list-disc space-y-1.5">
          <li>
            New rides and runs show up on their own: Strava tells CarbUp as
            soon as you upload, so there&rsquo;s no need to press Sync.
          </li>
          <li>
            Renaming, editing or deleting an activity on Strava now updates
            CarbUp too.
          </li>
          <li>
            If you remove CarbUp from your Strava settings, your CarbUp account
            and data are deleted, just like choosing Disconnect Strava here.
          </li>
          <li>
            The Sync button is still there if you want to catch up by hand.
          </li>
        </ul>
      </InfoBlock>

      <InfoBlock title="0.4.1 — Faster coach">
        <ul className="ml-4 list-disc space-y-1.5">
          <li>
            &ldquo;Explain my day&rdquo; now uses a faster, lighter Claude
            model, so the coach&rsquo;s explanation comes back sooner.
          </li>
        </ul>
      </InfoBlock>

      <InfoBlock title="0.4.0 — AI fueling">
        <ul className="ml-4 list-disc space-y-1.5">
          <li>
            Describe a meal: on Nutrition, type what you ate in one sentence
            (&ldquo;two eggs, toast and a latte&rdquo;) and CarbUp fills in the
            foods for you. Check the amounts, then add them to your diary.
          </li>
          <li>
            New Fueling coach on the dashboard: carb and protein targets for
            each day based on how long and how hard you trained and what you
            weigh, plus what to eat after a big ride and how many carbs to take
            per hour on long ones.
          </li>
          <li>
            &ldquo;Explain my day&rdquo; turns those targets into plain advice
            written by Claude. It only uses your own numbers, and if AI is
            unavailable you still get the same explanation in plain sentences.
          </li>
          <li>
            The sample dashboard and the home page preview now show an example
            &ldquo;Explain my day&rdquo; answer, so you can see the coach before
            connecting Strava.
          </li>
          <li>
            Carb and protein targets now match everywhere: the dashboard Fuel
            card and the Nutrition summary use the coach&rsquo;s targets.
          </li>
          <li>
            Fixed: describing a meal could count a food twice, like the milk in
            a latte or the rice inside a burrito.
          </li>
          <li>
            Strava sync no longer runs into Strava&rsquo;s rate limit, and food
            search is faster.
          </li>
        </ul>
      </InfoBlock>

      <InfoBlock title="0.3.0 — The redesign">
        <ul className="ml-4 list-disc space-y-1.5">
          <li>
            A new look on every page: rounded dark cards, bold type, and yellow
            buttons, with the same header and navigation everywhere. On phones
            the navigation opens from a menu button.
          </li>
          <li>
            CarbUp has a new address: carbup.dev. The old link takes you there,
            and you&rsquo;ll be asked to connect Strava once more.
          </li>
          <li>
            New home page that explains how CarbUp works, with a live
            &ldquo;today&rdquo; preview, a feature overview, and answers to
            common questions. If you&rsquo;re already connected you go straight
            to your dashboard.
          </li>
          <li>
            New sample dashboard (&ldquo;See sample day&rdquo;) so you can try
            CarbUp before connecting Strava.
          </li>
          <li>
            Redesigned dashboard: pick a day from the week bar at the top, then
            see your fuel (calories left, base + rides = target, and macros) next
            to what you&rsquo;ve eaten at each meal, with that day&rsquo;s
            workouts below.
          </li>
          <li>
            The day&rsquo;s intensity tag now uses the same scale as your
            workouts, so a Very Hard ride makes a Very Hard day.
          </li>
          <li>
            Nutrition has the same week bar, showing calories eaten each day,
            with arrows to look back by week. Today is always on the right.
          </li>
          <li>
            Logging food is easier to follow: pick a food on the left, then set
            the amount and add it on the right, just above your food diary.
            &ldquo;Create a food&rdquo; and &ldquo;Scan a barcode&rdquo; sit
            side by side under search.
          </li>
          <li>
            Carbs, protein, and fat have their own colours (yellow, blue, and
            purple) on the dashboard and Nutrition pages.
          </li>
          <li>
            Workouts has search, date range, and activity type filters, and a
            cleaner list with intensity tags.
          </li>
          <li>
            Trends cards line up in even rows, and the Fitness &amp; Freshness
            hover readout is no longer squished.
          </li>
          <li>
            Settings is simpler: profile and goal side by side, a live preview
            of your targets, and Strava, TrainingPeaks, and the app version
            together in one card.
          </li>
          <li>
            Faster everywhere: pages load only what they show, and each page
            now shows its layout the moment you click instead of waiting.
          </li>
          <li>
            Strava sync is much quicker: after your first import it only
            fetches recent activities and saves only what changed.
          </li>
          <li>
            Workout pages show your stats straight away, with the route map
            and charts filling in a moment later, and open almost instantly
            the second time.
          </li>
          <li>
            Nutrition keeps the last 12 weeks; the week arrows stop there.
          </li>
          <li>
            Fixed: older Nutrition weeks could be missing your ride calories.
          </li>
          <li>
            Fixed: saving Settings a second time could switch your goal back to
            the one the page opened with.
          </li>
          <li>
            Fixed: connecting Strava could sometimes fail with &ldquo;login
            session expired&rdquo;.
          </li>
          <li>
            Fixed: the Nutrition portion menu could list the same serving twice,
            and two pages logged errors behind the scenes.
          </li>
          <li>
            Better keyboard and screen reader support, including labelled
            settings menus and chart activity dots you can tab to.
          </li>
        </ul>
      </InfoBlock>

      <InfoBlock title="0.2.2 — Consistency and cleanup">
        <ul className="ml-4 list-disc space-y-1.5">
          <li>
            Effort scores now match everywhere. The Dashboard, Workouts, and
            workout pages use Strava&rsquo;s Relative Effort when a workout has
            one, the same as Trends, so a workout shows the same number on every
            page.
          </li>
          <li>
            Workout durations no longer show &ldquo;60 min&rdquo; or &ldquo;1h
            60m&rdquo;; a workout just under an hour now reads &ldquo;1h
            0m&rdquo;.
          </li>
          <li>
            Invalid food entries, meals, and custom foods are rejected with a
            clear error instead of being saved as zeros.
          </li>
          <li>
            The navigation bar is the same on every page and announces the
            current page to screen readers.
          </li>
          <li>
            The button for deleting a saved meal is now labelled differently
            from the one for removing a diary entry.
          </li>
          <li>
            Behind the scenes: smaller, better-organized pages and automated
            tests for the calorie and macro math.
          </li>
        </ul>
      </InfoBlock>

      <InfoBlock title="0.2.1 — Strava calorie sync fix">
        <ul className="ml-4 list-disc space-y-1.5">
          <li>
            Sync reuses calories it already has instead of re-fetching every
            activity.
          </li>
          <li>
            Requests to Strava are paced so a long history no longer burns
            through its rate limit.
          </li>
          <li>Sync backs off when Strava throttles it.</li>
          <li>
            Calories already imported are never wiped when Strava can&rsquo;t
            return them.
          </li>
        </ul>
      </InfoBlock>

      <InfoBlock title="0.2.0 — Food database">
        <ul className="ml-4 list-disc space-y-1.5">
          <li>
            Nutrition search now covers a full food catalog instead of a short
            fixed list: ~7,800 built-in USDA foods, with branded items pulled
            from USDA and Open Food Facts on demand and saved for next time.
          </li>
          <li>
            Pick a serving (&ldquo;1 cup&rdquo;, &ldquo;100 g&rdquo;, …) or a
            gram amount when adding a food.
          </li>
          <li>
            Recent, Frequent, and Mine tabs above the food list; your most-used
            foods rise to the top of results over time.
          </li>
          <li>
            Scan a barcode (or type the digits) to look a product up.
          </li>
          <li>
            Create your own foods with per-serving macros, then edit or delete
            them.
          </li>
          <li>
            Typo-tolerant search — &ldquo;chiken brest&rdquo; still finds
            chicken breast.
          </li>
        </ul>
      </InfoBlock>

      <InfoBlock title="0.1.1 — Dashboard target fix">
        <ul className="ml-4 list-disc space-y-1.5">
          <li>
            The dashboard no longer shows &ldquo;Target: 0&rdquo; and empty
            macro bars before you&rsquo;ve set your weight and goal.
          </li>
          <li>
            Until then it falls back to 2,400 kcal, the same as the nutrition
            page.
          </li>
        </ul>
      </InfoBlock>

      <InfoBlock title="0.1.0 — Initial release">
        <ul className="ml-4 list-disc space-y-1.5">
          <li>Strava connection.</li>
          <li>Ride-calorie import.</li>
          <li>Daily calorie and macro targets.</li>
          <li>Food diary.</li>
          <li>Saved meals.</li>
        </ul>
      </InfoBlock>
    </SettingsStaticPage>
  );
}
