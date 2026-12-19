# Spacedock Review action hierarchy

Reserve the filled yellow button for sending the final decision or sending comments. Use yellow outlines for other actions, including Share, creating an edit invitation, accepting it and saving a workflow revision. Use placement, spacing and type weight to establish priority within an area.

| Context | Prominent action | Nearby controls |
| --- | --- | --- |
| Header | Share | One press copies the page link and opens the panel with copy feedback. |
| Viewing access | Page link copied | Copy page link again stays beside the viewing scope. Done closes the panel. |
| Editing access | Create & copy edit invitation | Explain what the first person to sign in and accept can do, directly above the button. |
| Invitation banner | Sign in to accept or Accept invitation | Switch account beside the signed-in name. Close leaves the briefing readable. |
| Workflow edits | Save new version | Explain who will see the revision. |
| Finish review | Send decision or Send comments | Show the submit action for the selected mode. Opening Finish review uses an outline. |

Use the existing Review copy-on-open behavior described by Web ADR 0108. Opening Share copies the ordinary page link. Creating an edit invitation takes one additional press in Editing access. Associate the visible permission summary with that button for keyboard and screen-reader users. Keep a visible focus ring in both themes. When Share closes, return focus to its opener. A banner appearing above the briefing leaves the reader's focus in place.

Keep the copy animation and announce what was copied. Provide the specific link for manual copying when the clipboard is unavailable. While creating or accepting an invitation, show progress in place and prevent repeat submissions. Keep the editing draft and indicate where to retry on a failed save.

The JavaScript adapters in this directory are browser assets for the DE workflow coediting preview. Apply `review-share-copy.patch` at the assembled Review SDK root before building the preview. It restores the existing copy-on-open path for the coediting panel and sends its feedback to Viewing access. The Review SDK provides the briefing, its Share dialog and feedback controls. The preview host supplies the co-writer roster, invitation status and revision service. The adapters run outside the artifact's feedback frame.

Walk Share and the invitation banner on desktop and at 320 px in both themes. Check that Share copies the page link without creating an invitation, that the second press creates and copies one edit invitation and that each animated confirmation appears in its own section. Close and reopen Share to check that it copies the page link again. In a second session, check the account is beside Switch account, accept the invitation and open the same workflow.

Notion groups invitation and role controls together. Google Docs gives general access, copying a link and closing the panel distinct controls. [Notion sharing and permissions](https://www.notion.com/help/sharing-and-permissions) · [Google Docs file access](https://support.google.com/drive/answer/7166529?hl=en)
