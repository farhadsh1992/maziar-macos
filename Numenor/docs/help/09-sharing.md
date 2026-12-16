# Sharing a project with people

Keywords: share, invite, collaborate, link, access code, email, can edit, can view, remove access, tunnel, ngrok, cloudflared, same link, presence, who is here, cursor, shared with me, guest

## Invite someone

Click **Share** in the editor's top bar. Add each person by name and email and choose **Can edit** or **Can view**.
Each person gets their own link (copy it, or send it with **Email**) and an **8-character access code**, shown next to
their name and included in the email and copied text. **New code** replaces a code.

## Access codes and safety

The link alone opens nothing. In a browser the code is asked each time the link is opened (the sign-in lasts 12 hours
in that tab); their own Numenor asks once and remembers it. Ten wrong codes lock that link for 15 minutes. Invited
people only ever reach that one project — not your other projects, your folders or your AI. You can change anyone's
rights or **remove their access** at any time; their link stops working at once, even in an open editor.

## Sending invites by email

Set up **Email invites** once in the Share dialog (Gmail, Outlook, iCloud or any SMTP server, with an app password
that is kept only on this computer). Numenor then emails each person their link when you invite them.

## How the link reaches the internet

Sharing goes through a public link while Numenor runs: Cloudflare Tunnel if `cloudflared` is installed, else ngrok if
you have an ngrok account token, else localtunnel. Temporary addresses change each time sharing starts; under **Same
link every time**, paste the fixed address your free ngrok account includes (dashboard.ngrok.com/domains) so links keep
working after a restart. If sharing was on when Numenor stopped, it starts again by itself; only **Stop sharing** turns
it off for good. Your computer must be on and running Numenor for invited people to reach the project.

## See who's here

Everyone who has the project open shows in the top bar (initials in a coloured ring; hover for their access and file).
Their cursor has the same colour with their name. Click someone's name to jump to the file and place they are in.

## Projects shared with you

On the Projects page click **Add shared link** (left sidebar), paste the invite and enter its access code (asked only
once). The project stays listed under **Shared with me**, showing whether its owner's computer is reachable; **Open**
opens it in the owner's Numenor.
