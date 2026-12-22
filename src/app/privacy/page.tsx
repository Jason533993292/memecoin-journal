import type { Metadata } from "next";
import Link from "next/link";
import CommunityLinks from "@/components/CommunityLinks";

export const metadata: Metadata = {
  title: "Privacy Notice | Memecoin Journal",
  description: "How Memecoin Journal collects, uses, stores, and protects personal data.",
};

const LAST_UPDATED = "6 December 2026";
const CONTACT_EMAIL = "journal.memecoin@gmail.com";

function Section({ id, title, children }: Readonly<{ id: string; title: string; children: React.ReactNode }>) {
  return (
    <section aria-labelledby={id} className="scroll-mt-8 border-t border-[#e9e9e7] py-8 first:border-t-0 first:pt-0">
      <h2 id={id} className="text-xl font-bold tracking-tight text-[#37352f]">{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-6 text-[#5a5957]">{children}</div>
    </section>
  );
}

export default async function PrivacyPage({ searchParams }: { searchParams: Promise<{ embedded?: string | string[] }> }) {
  // The in-app legal panel loads this page with ?embedded=1. Links back to the app or across to the
  // other document would load a second copy of the app inside the panel, so they are hidden there.
  const embedded = (await searchParams).embedded === "1";
  return (
    <main className="legal-page min-h-screen bg-[#fbfbfa] px-5 py-10 text-[#37352f] sm:px-8 sm:py-14">
      <article className="legal-document mx-auto max-w-4xl rounded-2xl border border-[#e9e9e7] bg-white px-6 py-8 shadow-sm sm:px-10 sm:py-12">
        {!embedded && <nav aria-label="Legal navigation" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <Link href="/" className="font-medium text-[#0b63b6] hover:underline">Memecoin Journal</Link>
          <span aria-hidden="true" className="text-[#9b9a97]">/</span>
          <Link href="/terms" className="text-[#696864] hover:text-[#0b63b6] hover:underline">Terms of Use</Link>
        </nav>}

        <header className={embedded ? "max-w-3xl" : "mt-8 max-w-3xl"}>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#0b63b6]">Legal</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Privacy Notice</h1>
          <p className="mt-4 text-base leading-7 text-[#5a5957]">
            This notice explains how Memecoin Journal handles personal data when you use the app. It is written for a private trading journal, not an advertising platform.
          </p>
          <p className="mt-4 text-xs text-[#696864]">Last updated: {LAST_UPDATED}</p>
        </header>

        <aside className="mt-8 rounded-xl border border-blue-100 bg-blue-50/70 p-4" aria-label="Privacy summary">
          <h2 className="text-sm font-semibold text-[#173f73]">In short</h2>
          <ul className="mt-2 grid gap-2 text-sm leading-6 text-[#28598f] sm:grid-cols-2">
            <li>Your journal records are scoped to the Firebase account you use to sign in.</li>
            <li>We do not sell personal data or run advertising in the app.</li>
            <li>AI reviews are optional and use the provider and key you choose.</li>
            <li>You can export your trades and permanently delete your account.</li>
          </ul>
        </aside>

        <div className="mt-10">
          <Section id="controller" title="1. Who is responsible for your data">
            <p>
              Philippe.A, operating from Belgium, is the data controller for Memecoin Journal. For privacy questions, access requests, or concerns, contact us at{" "}
              <a className="font-medium text-[#0b63b6] hover:underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
            </p>
            <p>This notice applies to the Memecoin Journal web app and its public Privacy and Terms pages. It does not control websites or services operated by third parties.</p>
          </Section>

          <Section id="data" title="2. Information we process">
            <dl className="overflow-hidden rounded-xl border border-[#e9e9e7] text-sm">
              <div className="grid gap-1 border-b border-[#e9e9e7] bg-[#fbfbfa] px-4 py-3 sm:grid-cols-[11rem_1fr] sm:gap-5">
                <dt className="font-semibold text-[#37352f]">Account data</dt><dd>Email address, Firebase user ID, sign-in provider, and the authentication information Firebase needs to run your account.</dd>
              </div>
              <div className="grid gap-1 border-b border-[#e9e9e7] px-4 py-3 sm:grid-cols-[11rem_1fr] sm:gap-5">
                <dt className="font-semibold text-[#37352f]">Journal data</dt><dd>Trades, outcomes, P&amp;L, strategy and psychology tags, notes, screenshots, rules, goals, coin research and theses, tracked-wallet labels and public addresses, detected public on-chain activity and review status, optional ownership-verification timestamps, paper balances, wallet transactions, and dates you choose to save. Wallet ownership verification stores the result and a short-lived challenge, never a private key, seed phrase, or transaction approval.</dd>
              </div>
              <div className="grid gap-1 border-b border-[#e9e9e7] bg-[#fbfbfa] px-4 py-3 sm:grid-cols-[11rem_1fr] sm:gap-5">
                <dt className="font-semibold text-[#37352f]">Browser-only settings</dt><dd>Your AI provider choice and API key, theme choice, and similar presentation preferences stored in your browser profile.</dd>
              </div>
              <div className="grid gap-1 border-b border-[#e9e9e7] px-4 py-3 sm:grid-cols-[11rem_1fr] sm:gap-5">
                <dt className="font-semibold text-[#37352f]">Feedback data</dt><dd>Bug reports, suggestions, the app section you were viewing, theme, general device and browser type, viewport size, and—only if you allow a reply—your verified account email.</dd>
              </div>
              <div className="grid gap-1 bg-[#fbfbfa] px-4 py-3 sm:grid-cols-[11rem_1fr] sm:gap-5">
                <dt className="font-semibold text-[#37352f]">Technical data</dt><dd>Limited request, security, and rate-limit information needed to operate and protect the service.</dd>
              </div>
            </dl>
            <p>Do not enter seed phrases, private keys, recovery phrases, passwords, or other wallet secrets anywhere in the app.</p>
          </Section>

          <Section id="purpose" title="3. Why we use this information">
            <ul className="list-disc space-y-1 pl-5 marker:text-[#0b63b6]">
              <li>To create and secure your account, display your journal, and calculate analytics you request.</li>
              <li>To store and synchronize saved trade records, rules, and goals.</li>
              <li>To look up tokens, prices and public balances, sync linked wallets, detect duplicates and provide your private review inbox. If you enable auto-log for a wallet, this browser saves that preference for your account and can add eligible completed trades to your journal while the app is visible. Turn it off in Wallets at any time.</li>
              <li>To provide an optional AI review only after you choose a provider and make a request.</li>
              <li>To review bug reports and suggestions, and to reply when you ask us to contact you.</li>
              <li>To prevent abuse, troubleshoot reliability, and comply with applicable law.</li>
            </ul>
            <p>Where the GDPR applies, we process account and journal data to provide the service you request; process security data for our legitimate interest in protecting the service; and process optional AI requests when you choose to use that feature.</p>
          </Section>

          <Section id="storage" title="4. Where your data is stored">
            <p>Firebase Authentication manages sign-in. Journal records are stored in Supabase Postgres under your Firebase user ID and protected by row-level security. Legacy Firebase-configured deployments may store journal data in Cloud Firestore with owner-only security rules.</p>
            <p>Your saved trades, research, wallet bookkeeping, paper-capital settings, rules, and goals are stored in the database used by the deployment. Some preferences are intentionally browser-only, including your AI key and provider choice, theme choice, and similar presentation settings. Browser storage is not an encrypted password manager: anyone with access to an unlocked browser profile may be able to read it.</p>
            <h3 className="pt-2 font-semibold text-[#37352f]">Cookies, browser storage, and analytics</h3>
            <p>For aggregate service usage, we associate your verified account ID with its last visit and up to 14 recent UTC visit dates, removed on account deletion. Account &amp; privacy lets you opt into a five-minute online count for this session. While enabled, visible tabs report a timestamp about every two minutes. Turning it off stops updates. The private dashboard displays totals only.</p>
            <p>Optional Google Analytics 4 may be enabled after you choose “Allow analytics” in the site’s privacy-choice prompt. If enabled, it measures site visits and page views. The Google tag is not loaded if you decline or have not made a choice. You can reopen “Privacy choices” at any time. Advertising storage, Google signals, and ad personalization are disabled in this integration.</p>
            <p>When you allow analytics, we also count signed-out browsers, including those using Guest mode. A random browser ID in local storage rotates after 30 days. Visible tabs report about every two minutes. We store a hash of the ID and the last visit and Guest mode times separately from accounts. The online window is five minutes. Inactive records expire from reports after 30 days and are removed on the next visit report. Declining removes the local ID and stops reporting.</p>
            <p>Google Analytics may use first-party analytics cookies and processes browser, device, network, and page-activity data. Google states that Analytics collects IP addresses during transmission but does not log or store them. We do not intentionally send your account email, wallet addresses, journal records, or investing data to Google Analytics. See Google’s <a className="font-medium text-[#0b63b6] hover:underline" href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">Privacy Policy</a> for its handling details.</p>
            <p>The app uses browser storage to provide features you choose to use: Firebase sign-in persistence, temporary guest entries, unsent drafts, theme and display preferences, navigation state, and an optional AI provider key that you save. Session storage is used for temporary, tab-scoped state; local storage can remain in your browser profile after you close the tab. Firebase and hosting providers may also process technical data needed to authenticate requests, complete sign-in redirects, maintain security, and deliver the service.</p>
            <p>These storage features are not used by us for advertising or visitor profiling. Clearing browser site data can sign you out and remove guest entries, unsent drafts, saved local preferences, or your locally stored AI key. Account data already synchronized to the journal database is not removed by clearing browser data; use the account deletion controls to delete saved account data.</p>
            <p>Google Analytics is optional and activates only after you allow it. Declining does not affect use of the app. A browser’s “Do Not Track” setting also prevents the tag from loading.</p>
          </Section>

          <Section id="ai" title="5. AI coach and your API key">
            <p>The AI Coach is optional. Your key is stored in local browser storage, not Firestore. When you request an AI review, the app sends the key over HTTPS to its server and forwards it only to the provider you selected: DeepSeek, Google Gemini, or OpenAI. The service does not use a shared site-owned AI key.</p>
            <p>For an AI review, the app can process up to 100 recent trades to create a summary and forwards at most 15 reduced recent trade records, up to five reduced saved research entries, and any question you write. The forwarded trade sample can include token symbols, outcomes, P&amp;L, tags, and setup names. The research sample can include a coin name and symbol, research stage, thesis, bull and bear cases, invalidation, confidence, and tags. It excludes token and wallet addresses, trade notes, screenshots, research sources, research timelines, and private decision-journal entries. We do not intentionally save API keys, full AI request bodies, or provider responses in Firestore or application logs.</p>
            <p>Each selected AI provider has its own privacy terms and retention practices. Review them before using the feature, and remove and revoke a key promptly if you believe it was exposed.</p>
          </Section>

          <Section id="sharing" title="6. Service providers and disclosures">
            <p>We use Google Firebase for authentication, Supabase Postgres for journal storage, and Railway or Vercel for hosting and server endpoints depending on the deployment. Legacy Firebase-configured deployments may use Cloud Firestore. If you opt into analytics, Google Analytics receives the limited visit and page-view data described above. Public Solana RPC and market-data services are contacted when you request a lookup, and your selected AI provider is contacted when you request a review.</p>
            <p>These providers may process data in countries outside Belgium or the European Economic Area. Their handling of data is governed by their own terms, privacy notices, and applicable transfer safeguards. We may also disclose data where required to comply with law, enforce rights, or protect users and the service.</p>
            <p>We do not sell personal data, use it for behavioural advertising, or knowingly allow third parties to use it for their own marketing.</p>
          </Section>

          <Section id="retention" title="7. Retention and deletion">
            <p>Your account remains in Firebase Authentication while active. Journal records are retained in Supabase Postgres, or in Firestore for a legacy Firebase-configured deployment. You can export trades from the Trade Journal and use the account menu to delete your sign-in and journal data after recent re-authentication. A minimal Firebase user ID revocation marker may be retained in Supabase to prevent a previously issued sign-in token from restoring deleted records.</p>
            <p>The deletion flow also clears this app&apos;s account-scoped local settings from the browser where you complete it. It cannot clear data from other browsers or devices, so remove AI keys and local settings there as well. Short service-security records may remain only as long as needed for security, legal, or operational purposes.</p>
          </Section>

          <Section id="rights" title="8. Your privacy rights and complaints">
            <p>Depending on applicable law, you may have rights to access, correct, delete, restrict, object to, or receive a portable copy of your personal data. You can correct journal records in the app, export trades from the Trade Journal, and delete your account from the account menu.</p>
            <p>For other requests, email <a className="font-medium text-[#0b63b6] hover:underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> from the email associated with your account, describing the request. We may ask for enough information to verify your identity. Where the GDPR applies, we aim to respond within one month unless a lawful extension is needed.</p>
            <p>If you are in Belgium or the EEA and believe your data-protection rights have not been respected, you may lodge a complaint with the <a className="font-medium text-[#0b63b6] hover:underline" href="https://www.dataprotectionauthority.be/" target="_blank" rel="noreferrer">Belgian Data Protection Authority</a> or your local supervisory authority.</p>
          </Section>

          <Section id="security" title="9. Security, children, and changes">
            <p>We use technical measures intended to protect the service, including Firebase account controls, database row-level security or Firestore access rules according to deployment, authenticated server endpoints, and rate limits. No online service can guarantee absolute security, so keep your sign-in credentials and devices secure.</p>
            <p>Memecoin Journal is not intended for children. Do not use the service if you are below the minimum age required to consent to online services where you live.</p>
            <p>We may update this notice as the service or legal requirements change. We will post the updated version here and revise the “Last updated” date. Material changes will be communicated through the service where reasonably practical.</p>
          </Section>
        </div>

        <footer className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-[#e9e9e7] pt-6 text-xs text-[#696864]">
          <span>© {new Date().getFullYear()} Philippe.A · Memecoin Journal</span>
          {!embedded && <Link href="/terms" className="font-medium text-[#0b63b6] hover:underline">Read the Terms of Use</Link>}
          <CommunityLinks />
        </footer>
      </article>
    </main>
  );
}
