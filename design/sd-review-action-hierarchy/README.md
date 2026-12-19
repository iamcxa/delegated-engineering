# Spacedock Review action hierarchy

Reserve the filled yellow button for sending the final decision or sending comments. Use yellow outlines for the other action buttons, including the most prominent action in Share, its confirmation, the invitation banner and the workflow editor. Use placement, spacing and type weight to establish priority within an area.

| Context | Prominent action | Nearby controls |
| --- | --- | --- |
| Share | Copy page link | Invite to edit beside the co-writers. Done at the bottom. |
| Creating an edit invitation | Create & copy invitation | Cancel beside it. The page link stays in Viewing access. |
| Invitation banner | Sign in to accept or Accept invitation | Switch account beside the signed-in name. Close leaves the briefing readable. |
| Workflow edits | Save new version | Explain who will see the revision. |
| Finish review | Send decision or Send comments | Show the submit action for the selected mode. Opening Finish review uses an outline. |

Open invitation confirmation in the editing section. Move keyboard focus to the permission summary and return it to Invite to edit when canceling. Keep a visible focus ring in both themes. When Share closes, return focus to its opener. A banner appearing above the briefing leaves the reader's focus in place.

Keep the copy animation and announce what was copied. Provide the specific link for manual copying when the clipboard is unavailable. While creating or accepting an invitation, show progress in place and prevent repeat submissions. Keep the editing draft and indicate where to retry on a failed save.

The two JavaScript adapters in this directory are the browser assets for the DE workflow coediting preview. The existing Review SDK provides the briefing, its Share dialog and feedback controls. The preview host supplies the co-writer roster, invitation status and revision service. The adapters preserve those contracts and run outside the artifact's feedback frame.

Walk the two Share states and the invitation banner on desktop and at 320 px in both themes. Check that the outline stays when the prominent action changes, that the permission summary gets keyboard focus and that the existing copy feedback still appears. In a second session, check the account is beside Switch account, accept the invitation and open the same workflow.

Notion groups invitation and role controls together. Google Docs gives general access, copying a link and closing the panel distinct controls. [Notion sharing and permissions](https://www.notion.com/help/sharing-and-permissions) · [Google Docs file access](https://support.google.com/drive/answer/7166529?hl=en)
