# Spacedock Review action hierarchy

Reserve the filled yellow button for sending the final decision or sending comments. Use yellow outlines for other actions, including Share, creating an edit invitation, accepting it and saving a workflow revision. Use placement, spacing and type weight to establish priority within an area.

| Context | Prominent action | Nearby controls |
| --- | --- | --- |
| Header | Share | One press copies the page link and opens the panel with copy feedback. |
| Viewing access | Page link copied | Show the scope and expiration beside the small Copy page link action. |
| Editing access | Create & copy | Label the action as an edit invitation and explain what the first signed-in person to accept can do. |
| Manage sharing | Current co-writer and pending counts | Expand for the roster, pending invitations and comment visibility. |
| Invitation banner | Sign in to accept or Accept invitation | Switch account beside the signed-in name. Close leaves the briefing readable. |
| Workflow edits | Save new version | Explain who will see the revision. |
| Finish review | Send decision or Send comments | Show the submit action for the selected mode. Opening Finish review uses an outline. |

Use the existing Review copy-on-open behavior described by Web ADR 0108. Opening Share copies the ordinary page link. Creating an edit invitation takes one additional press in Editing access. Associate the visible permission summary with that button for keyboard and screen-reader users. Keep a visible focus ring in both themes. The invitation banner leaves the reader's focus in place.

Use one fixed copy confirmation below the Share header. After a successful copy and its animation, a mouse-opened panel closes after two seconds if the pointer stays outside it. Entering the panel pauses dismissal. After the pointer has entered, allow a short grace period when it leaves both the panel and its Share button. Keep the panel open during an invitation request, after copy failure or while Manage sharing is expanded. Keyboard and touch users close the panel explicitly. The header close button, Escape and outside click all use the Review SDK dismissal and focus handling. While desktop Share is open, the Review shell receives pointer events over the artifact so leaving the panel for the document follows the same dismissal rule.

Keep the copy animation and announce what was copied. Provide the specific link for manual copying when the clipboard is unavailable. While creating or accepting an invitation, show progress in place and prevent repeat submissions. Keep the editing draft and indicate where to retry on a failed save.

The JavaScript adapters in this directory are browser assets for the DE workflow coediting preview. Apply `review-share-copy.patch` at the assembled Review SDK root before building the preview. It restores the existing copy-on-open path, keeps both copy results in the same region and routes timed dismissal through the SDK. The Review SDK provides the briefing, its Share dialog and feedback controls. The preview host supplies the co-writer roster, invitation status and revision service. The adapters run outside the artifact's feedback frame.

Walk Share and the invitation banner on desktop and at 320 px in both themes. Check that Share copies the page link and that the second press creates and copies one edit invitation. Check the shared animation location, idle mouse dismissal, pointer entry and exit, and the persistent keyboard, touch, management and failure states. In a second session, accept the invitation and open the same workflow editor.

Notion groups invitation and role controls together. Google Docs gives general access, copying a link and closing the panel distinct controls. [Notion sharing and permissions](https://www.notion.com/help/sharing-and-permissions) · [Google Docs file access](https://support.google.com/drive/answer/7166529?hl=en)
