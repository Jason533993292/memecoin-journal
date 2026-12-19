# Crypto Journal private preview

## Getting started

Sign in with the invited, verified account. Open **Workspace → Crypto investing · Private** at the top of the sidebar. On a smaller screen or with a collapsed sidebar, use **Crypto** in the header. Switching workspaces remembers the choice on this device for that user. A pending guest import, sign-in action or explicit trade link takes priority. Switching directly from a filtered Trades tab keeps its filter in the current history entry. Refresh stays in Crypto Journal. Returning restores the filter without repeating the original sign-in action.

Choose **Tutorial** or press **?** for a 15-step guided practice portfolio. Follow a sample swing from its first plan through a partial exit, fees and a final review. The examples stay in memory and never save to your journal.

- Click the highlight or **Continue** to advance. Use **Back** to revisit a step. The left and right arrows or **K** and **L** also work.
- **Skip tutorial**, **Esc** and the close button return to your original view with filters intact. The section name in the tutorial opens that section of your own journal. **Finish** returns to Overview.

Outside the tutorial, press **N** to add an item for the current section or **Esc** to close a panel. Privacy policy, Terms of service and Data & export are in the footer. Use **Memecoin Journal** to return to the main journal or access full account controls.

## Recording a trade

- For a standalone spot purchase, choose **Log spot trade**. Sell the same asset on the same network to reduce it. Asset symbols use uppercase. Network names ignore case. Give distinct assets with the same ticker distinct identifiers.
- For a swing, add a strategy or start from a thesis. Enter the entry, stop, target, quantity, rationale and review date. The optional risk amount sizes the quantity by dividing the budget by the distance to the stop and rounding down. You must select **Use quantity** to apply it. Planned price risk excludes fees, slippage and gaps.
- Record executed buys and sells from **Swings**. A plan records its own strategy checklist and locks after the first fill. A partial exit leaves the rest open. The final sale sends the swing to the review queue. Remove its closing review before correcting fills. Start a new swing for a re-entry.
- **Recurring** creates in-app reminders. Recording a completed purchase advances one interval from the scheduled date. Pausing keeps the date. Correct the schedule manually if a purchase is subsequently deleted.
- Prices, fees and fills are manual. The workspace records long-only spot trades in USD. It has no exchange connection, live quotes, orders or background purchases. A dated price applies to the matching asset and network. Missing prices and prices older than a position’s last fill are excluded from its valuation.

## Calculations

The ledger keeps standalone holdings separate from each swing, even for the same asset. Fills sort by UTC date and retain recorded order within a day. Quantities accept up to 18 decimal places. Buys add fees to cost basis. A sale releases the average cost of the units sold and deducts its fee once. The closing sale releases all remaining cost. The ledger rejects a sale that exceeds holdings on its execution date.

For example, buy two units at $100 with a $2 fee. Sell one at $110 with a $1 fee. The sale realizes $8, with $101 cost remaining. Sell the last unit at $115 with a $1 fee for $13 more. The final net is $21. **Performance** compares closed swings only. R expresses net realized profit or loss divided by the original planned price risk. These are journal calculations, not a tax report.

## Access, data and recovery

The sign-in bridge enables the switch for the invited identity. Both investing endpoints independently check the Firebase token and current account, including UID, email verification, exact invited email and disabled status. The server uses the user's Firebase token with the Supabase publishable key and existing row-level policies. The email digest only avoids displaying the address in the source. It does not authenticate anyone. Client code and screenshots must contain no private records.

The preview uses the existing user settings row, inside `preferences.cryptoInvestingPreview`. It needs no database migration. Saves compare the existing timestamp and preserve other preferences. If another tab wins, export the unsaved draft before reloading. The 45,000-byte preview limit includes rules and goals. An early warning appears at 85%. Keep an independent export before replacing records. Downloaded JSON contains readable financial information.

**Data & export** accepts v1 and v2 investing exports. New saves and restores reject future-dated executions, completed reviews and manual prices. Future plans and reminders are supported. Restore replaces the investing book only after typing `REPLACE`. Clearing requires `CLEAR` and leaves the main journal intact. New sections and exact fractional quantities can be lost if an old server version rewrites the settings. Keep the current schema guard and export v2 records before rolling back the editor.

## Local verification

From a clean checkout with dependencies installed, use synthetic service settings and an unused localhost port. The investing browser tests intercept sign-in and storage with test fixtures. The anonymous API check goes to the local Next.js handler. These checks do not prove a real Google sign-in or a production database write.

```sh
npm run lint
npm test
export NEXT_PUBLIC_DATA_BACKEND=supabase
export NEXT_PUBLIC_SUPABASE_URL=https://ux-local-fixture.supabase.co
export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=local-ui-fixture
npm run build
npm run test:e2e:desktop -- e2e/investing.spec.ts
```
