# DeleteTweets 2.0 · Chrome preview

Review an exported X archive locally. Shortlist selected posts and replies, open them manually, or use a separate removal queue in Chrome. This build uses the English desktop X interface in your signed-in browser. It has no paid API dependency, server, analytics, or credential fields.

[Download the Chrome extension (ZIP)](https://github.com/carterverse/DeleteTweets/archive/refs/heads/main.zip) · [Installation](#start-with-local-review) · [Source and tests](#source-and-tests)

**This build has only been tested with synthetic data and simulated browser controls.** No live X deletion was attempted. X can change its interface. X [prohibits website scripting](https://help.x.com/en/rules-and-policies/x-automation) and may permanently suspend your account. Use local review and manual removal to avoid scripting X. Deletion is irreversible. Suspensions and account deletion are separate outcomes.

## Start with local review

1. Keep a backup. [Request your X archive](https://help.x.com/en/managing-your-account/how-to-download-your-x-archive) and extract the ZIP on your computer.
2. Download and extract the extension ZIP separately from your X archive. In desktop Chrome open `chrome://extensions`, enable Developer mode, select **Load unpacked**, and choose the extracted folder containing `manifest.json` (usually `DeleteTweets-main`). Keep the folder in place. No terminal or pasted console code is needed.
3. Open **DeleteTweets** from the extensions menu. Try the six fictional entries or choose **Open post files**. Select only the archive's `data/tweets.js` or `tweet.js` plus any numbered post parts together. Never select the whole archive or private messages.
4. Enter the IDs or URLs of posts to protect, including your pinned post. Add project names or phrases you want protected. The archive does not reliably record current pinned status. Protection wins over any shortlist decision. Check for any protected IDs absent from the archive.
5. Try **Reply** and a date range first. Dates include both endpoints in US Central time. Terms separated by commas match any literal substring, ignoring case. A blank search displays all types matching your other filters. Review original posts and quotes separately. Long-form content, deleted posts, edits and missing context can make the archive incomplete.
6. Choose **Keep** or **Shortlist**. Bulk shortlisting requires a nonempty topic, type or date filter. It covers unreviewed matches across all pages. Undo reverses a review choice only. **Save progress** stores choices, IDs and filters locally in JSON. Keep this file private. Reload the same archive before importing saved progress. The previous offline reviewer's progress format is supported.
7. To work manually, choose **Open on X** and check the full thread. Use X's own control to undo a repost, then select **Checked** here. Reposts are detected heuristically and excluded from automated submission. No automatic action occurs during import, filtering or shortlisting.

## Optional removal queue for your own posts

1. Sign in to your own X account in the same Chrome profile. Use English desktop X and keep the extension tab open. No password, cookies, tokens or account export should be shared with anyone.
2. Select **Review removals**, enter your signed-in handle and choose **Build local preview**. This covers only shortlisted matches in the current filters. The default run size is one. Review the exact dates, texts and IDs, including any additional preview pages. Use **Keep** to exclude an item before building a fresh preview.
3. **Check first post on X** opens a separate work tab and checks the profile and status without clicking Delete. Leave the work tab alone. If this check fails, stop and use manual review. The first check cannot predict if a later confirmation or acknowledgment will work.
4. Only if you intend to permanently remove the listed posts, confirm the pinned-post check, type the exact phrase shown and choose **Delete reviewed posts**. Start with one post you already intend to remove. Verify its status directly on X before considering another run.
5. **Stop after the current step** requests a pause. It cannot reverse a submission already sent. An ambiguous confirmation, missing post, changed account, unexpected notification, or navigation failure stops the run. Do not click a leftover confirmation. Inspect the work tab and dismiss it manually. Respect any limits X displays.
6. Acknowledged means a recognized success notice appeared in X. No independent server-side removal verification is claimed. An unconfirmed submission stays blocked from automatic replay. Review uncertain IDs manually on X. Mark them checked when resolved. Save progress again when finished.

### Privacy and recovery

* The archive is read into the extension page's memory. The extension has access to x.com and extension-local storage only, plus script execution permission. Its driver receives the handle, post ID and operation. Opening links or the work tab contacts X normally and may create browser history.
* Before a final click the extension records the post ID, attempt status and time in the local Chrome profile. The extension does not store account credentials or post text. Uninstalling it, clearing its data, changing its install path or using another profile may lose this history. Reconcile pending items on X before switching installations. Progress JSON holds review decisions separately.
* Reopening the extension never restarts a deletion run. To resume, load the same archive and saved progress, then rebuild the preview. Prior acknowledged or pending IDs remain excluded in the same installation. If the archive includes stale, inaccessible or missing posts, inspect them manually and use **Checked** to advance.
* Deleting a post cannot remove third-party copies. If you intend to close the entire account, see [X's deactivation instructions](https://help.x.com/en/managing-your-account/how-to-deactivate-x-account) before choosing a method.

## Source and tests

Derived from [carterverse/DeleteTweets at f538d1c](https://github.com/carterverse/DeleteTweets/tree/f538d1c371d6df261b3b1c998a90cdd4328735cc). This replaces the two console entry points with a single Manifest V3 extension. The former alternative script is an inert notice. The old live timeline crawl, hardcoded request parameters and repeated retry loop have been retired. Archive input is required. The loader works on a recent Chrome release with document-targeted script injection. This download contains the full source and [MIT license](LICENSE).

Run `node --test tests/*.cjs` from this directory using Node 22 or newer. The tests use synthetic fixtures and simulate Chrome and the X page. They do not visit X, install the extension, measure live throughput or contact any service.
