# Admin guide — Jesus Reigns TV

A plain-language guide for ministry staff who look after the website. It describes the screens exactly as they are labelled
in the administration panel. Words in **bold** are the names of buttons, menus and fields you will see.

If you are new: read sections 1 to 3 first, then only the sections for your role (the table in section 2 tells you which).

**Contents**
1. Getting in
2. Roles: who can do what
3. Things that work the same on every screen
4. Dashboard
5. Website content
6. Media library (videos and categories)
7. Events and registrations
8. Announcements
9. Member resources
10. Members
11. Prayer requests
12. Testimonies
13. Newsletter subscribers
14. Contact messages
15. Partners and offers of support
16. Donations
17. Recurring giving
18. Refunds
19. Giving settings
20. Staff roles
21. What the panel cannot do (yet)
22. Looking after people's information

---

## 1. Getting in

1. You need a free account on the website. Go to the website, choose **Join the Ministry** and follow the steps, then open the
   confirmation email and press its button.
2. Ask a **Super Administrator** to give your account a staff role (section 20). You cannot give yourself one.
3. Sign in on the website. An **Admin** link appears in the top menu. It takes you to `/admin`.

The panel has a menu on the left with the headings **Overview**, **Website**, **People**, **Partnership and giving** and
**Access**. You only see the items your role allows. At the bottom of the menu are your name, your roles, **View the website**,
**My member dashboard** and a sign-out button.

Changes you save go live on the website straight away. There is no separate "publish the website" step.

## 2. Roles: who can do what

A person can hold more than one role. The **Staff roles** screen shows the same summary.

| Role | In short | Menu items they see |
|---|---|---|
| **Super Administrator** | Full access, including who else has access. | Everything |
| **Ministry Administrator** | Runs the ministry side. No access to money. | Dashboard, Website content, Media library, Events, Announcements, Member resources, Members, Prayer requests (including confidential ones), Testimonies, Newsletter subscribers, Contact messages, Partners (offers of support only), Giving settings (categories and bank details) |
| **Media Manager** | Looks after the media library. | Dashboard, Media library |
| **Events Manager** | Looks after events and registrations. | Dashboard, Events |
| **Prayer Team** | Cares for prayer requests and testimonies. | Dashboard, Prayer requests (not confidential ones), Testimonies |
| **Partnership / Finance Manager** | Looks after partners and giving. Payment records are read-only. | Dashboard, Partners, Donations, Recurring giving, Refunds, Payment notifications, Giving settings |

The menu only hides screens. What each person can really see and change is enforced by the database, so a role cannot reach
another area's information even by typing its address.

## 3. Things that work the same on every screen

- **Search and filters** sit above each list. Lists show 20–25 rows a page, with **Previous** / **Next** below.
- **Export CSV** downloads what the current filters show, as a spreadsheet file. Exports contain personal information: keep
  them on ministry devices and delete them when finished.
- Anything that cannot be undone (deleting, cancelling, unpublishing) asks you to confirm first.
- Items still showing invented example text have a **Placeholder** badge, or start with `[Placeholder]`. Replace or remove
  them before launch.
- Each form shows what went wrong under the field, and a short message at the bottom of the screen when something is saved.

## 4. Dashboard

**Who:** every staff role.

The **Dashboard** shows figures for the areas your role looks after (figures outside your role are not shown):
registered and new members, deletion requests, upcoming events, event registrations, new prayer requests, pending
testimonies, new contact messages, newsletter subscribers and published videos. Each figure links to its screen.

- Change **Period** (Last 7 days, Last 30 days, Last 90 days, This month, This year) to change the "new" figures.
- Finance managers and super administrators also see **Partnership and giving**: active partners, monthly and annual
  recurring totals, once-off and recurring gifts received in the period, and **Contributions by partnership category**.
- The figures and lists in the panel refresh by themselves when you come back to the browser tab, and about once a minute
  for prayer requests, testimonies, contact messages, registrations and gifts while the tab is open. There is no need to
  reload the page.
- **Recent activity** lists the latest changes in your areas ("Donation added", "Member profile updated"…). Sensitive records
  such as prayer requests are listed without their contents.

## 5. Website content

**Who:** Super Administrator, Ministry Administrator.

This is where the words, links and images on the public website are changed.

1. Open **Website content**. On the left are the sections, grouped as **Homepage** (Hero, The vision, Meet the visionary,
   Join the ministry, Partner with the vision, Other section introductions), **Ministry information** (Contact details,
   Social media links, Logo, Search and sharing, Contact page), **About**, **Founder** (Founder biography) and **Legal** (Privacy policy,
   Terms and conditions, Donation policy). Sections that still have placeholder text say so.
2. Choose a section. Each field shows the text the website uses now, in grey, when nothing has been saved for it.
   - Leave a field **empty** to keep that default text.
   - Press **Start from the current website text** to copy the default into the field and edit it.
3. Images: press **Upload image** (JPEG, PNG, WebP, AVIF, GIF or SVG) or paste a full `https://` link under
   **Or image address**. Uploading fills the address in, but nothing changes on the website until you save.
4. Press the **Save …** button at the bottom of the section (for example **Save hero**). **Discard changes** throws away what
   you typed. Each section is saved on its own; if you leave with unsaved changes you are asked first.

Notes:
- **Logo** is the logo for dark backgrounds (SVG or transparent PNG). Until one is uploaded the site shows the name as text.
- **Social media links**: a link left empty is simply not shown.
- **Search and sharing**: **Default description** is the short text search engines and shared links show for pages that
  have no description of their own (keep it under about 160 characters; anything over 300 is cut). **Default share image**
  is the picture shown when a link to the site is shared (1200 × 630 pixels works best). Leave either empty to use the
  built-in one. Pages show the change straight away; Facebook, WhatsApp and similar apps pick it up after the website is
  next rebuilt, because they read the page before it loads.
- **Legal pages** have a **Version** and a **Date adopted** field. While **Date adopted** is empty the page shows a notice that
  it is a draft for legal review. Fill it in only after a legal adviser has reviewed the text and the ministry has adopted it.
  Change **Version** whenever the policy changes: new members' consent is recorded against it.
- The text in the policy fields uses simple formatting: a blank line starts a new paragraph, a line starting with `## ` is a
  heading, and lines starting with `- ` make a list.
- Links must start with `https://` (or be a page on this site, such as `/watch`). Others are refused.

## 6. Media library (videos and categories)

**Who:** Super Administrator, Ministry Administrator, Media Manager.

Videos are hosted on YouTube (the ministry's channel is https://www.youtube.com/@JesusReignsTv); the website shows them.

### Add a video
1. On YouTube, open the video, press **Share** and copy the link.
2. In **Media library**, press **Add a video** and paste it into **YouTube link**. Only YouTube links are accepted.
3. Fill in **Title**. **Web address** (the end of the page address, `/watch/…`) is filled in from the title.
4. Optional: **Short description** (one or two sentences for video cards), **Description**, **Category**, **Speaker**,
   **Message date** (when it was preached or recorded), and a **Custom thumbnail** (without one, YouTube's picture is used).
5. Under **Visibility**:
   - tick **Published — visible on the website** to show it. You can then tick **Schedule for later instead of publishing
     now** and choose **Go live at** (your local time);
   - tick **Featured** to show it in the homepage and Watch page feature spots (only while it is published).
6. Press **Add and publish** (or **Save draft** if not published).

### Change, publish, feature or delete
- Each row in the list has **Edit**, **Publish** / **Unpublish** and **Feature** / **Unfeature**. A video with no YouTube link
  shows **No YouTube link** and cannot be published until one is added.
- To delete: **Edit**, then **Delete video**, and confirm.
- Filter with **Search videos**, **Category** and the buttons **All / Published / Scheduled / Drafts / Featured**.
- The newest published video is shown on the homepage as the latest message.

### Categories
Press **Categories** at the top of Media library.
- **Add a category**: **Name**, **Web address**, **Description**, **Show in the homepage "Watch and grow" strip**, and
  **Visible on the website**.
- Use the up/down buttons to change the order visitors see. **Hide** keeps the category and its videos but removes it from
  the filters; **Show** brings it back.
- Changing a category's web address breaks links people have already shared.

## 7. Events and registrations

**Who:** Super Administrator, Ministry Administrator, Events Manager.

### Create an event
1. **Events → Create an event**.
2. **Title**; **Web address** (`/events/…`) is filled in from the title; **Type of event**; **Status**.
   Everything except **Draft** is shown on the website; **Postponed** and **Cancelled** show a notice.
3. **Date and time**: **Time zone** first (times you enter are in that zone), then **Date**, **Start time**, optional
   **End time**, and **End date** only if it ends on a later day.
4. **Location**: tick **This is an online event** and give the **Online link**, or fill in **Venue**, **Street address**,
   **City**, **Country**.
5. **Description**: **Short description** (for event cards; needed before publishing) and **Full description**.
6. **Poster**: upload or link a poster image (portrait works best).
7. **Registration**: either a **Registration link** to another site (e.g. a ticketing page), or tick **Take registrations on
   this website**. **Capacity** is the total number of attendees; when it is full, new registrations go on a waiting list.
   Leave it empty for no limit.
8. **Contact** details (optional) and **Feature this event on the homepage**.
9. Press **Create event**. Choosing Draft keeps it hidden.

**Duplicate** copies an event as a draft, so you only change the date and details.

### Registrations
Press **Registrations** on an event. You see who registered, how many people each brings, and their status.
- **Attended** marks someone as having come.
- **Give a place** moves someone from the waiting list to registered (you are warned if there are not enough places).
- **Cancel** cancels a registration; **Restore** undoes that.
- **Export CSV** downloads the list, for example to contact everyone.

People get a confirmation email when they register (or a waiting-list email). Visitors without an account can book at most
5 places at once.

### Cancel or delete an event
- **Cancel event** keeps the event on the website with a Cancelled notice and closes registration. **Everyone with a current
  registration is emailed automatically** if the event has not taken place yet.
- People who registered are also emailed automatically when you save a change to the **date, time or venue**, or set the
  event to **Postponed**, or put a cancelled or postponed event back to **Published**. Each save that changes the date or
  venue sends one email, so make all your corrections before you save. Other edits (title, description, places) send nothing.
- **Delete** permanently removes the event **and all its registrations**. Export the registrations first if you need a record;
  usually cancelling is better.

## 8. Announcements

**Who:** Super Administrator, Ministry Administrator.

Announcements for **Signed-in members** and **Active partners** appear on the member dashboard. Announcements for
**Everyone** also appear on the website's **home page**, under the main banner, from their publish date until their
**Stop showing on** date. The home page shows the three newest (pinned first); a visitor can dismiss one, which hides it in
that browser only. An announcement whose title or message still contains `[Placeholder]` is not shown on the home page.

1. **New announcement**: **Title**, **Message**, **Who can see it** (**Everyone**, **Signed-in members** or **Active
   partners**).
2. **Publishing**: **Draft (not visible)**, **Publish now**, or **Schedule for later** with a **Publish on** date.
3. Optional **Stop showing on** (leave empty to keep it up until you remove it) and **Pin to the top of the list**.
4. Press the button at the bottom (its wording follows your choice, e.g. **Publish now** or **Save draft**).

Use the **Show** filter (Live now, Scheduled, Drafts, Expired) to find older announcements.

## 9. Member resources

**Who:** Super Administrator, Ministry Administrator.

Documents, recordings and links offered on the member dashboard.

1. **Add resource**: **Title**, **Description**, **Type**, **Who can access it**.
2. **Where it lives**: **Upload a file** (up to 50 MB; uploaded files are private, only the chosen audience can download them)
   or **Link to it**.
3. **Order** (lower numbers first) and **Published: show it to the chosen audience**, then **Save resource**.

## 10. Members

**Who:** Super Administrator, Ministry Administrator.

**Members** lists everyone with a free account. Open a member to see their profile, communication preferences (members change
these themselves) and any request to delete their account. **Export CSV** downloads the list.

### Deleting an account
Members ask for deletion themselves, in their account settings. You can only delete an account whose owner asked.
1. Set **Show** to **Deletion requested** and open the member.
2. Read the request and the reason, then press **Delete this account**.
3. Type the member's email address exactly to confirm, then **Delete account**.

Deleting removes their sign-in, profile, preferences and saved videos. Their giving records, event registrations, prayer
requests and testimonies are kept, without the link to their account. A newsletter subscription is separate: remove it under
Newsletter subscribers if they asked for that too. Accounts that hold a staff role cannot be deleted until a Super
Administrator removes their roles.

## 11. Prayer requests

**Who:** Super Administrator, Ministry Administrator, Prayer Team.

Prayer requests are never shown publicly. A request marked **Confidential** ("submit privately") is visible only to Ministry
and Super Administrators; the Prayer Team does not see it at all.

1. **Prayer requests** opens on **Open (new or praying)**. Filter by **Status**, **Category**, **Assigned** (Anyone, Assigned
   to me, Unassigned) and, for leadership, **Confidential**.
2. Open a request to read it. If the person said **No follow-up**, their email is hidden and the screen reminds you to pray
   but not to contact them.
3. **Status and assignment**: change **Status** (Pending = nobody has picked it up; Praying; Followed up = someone has
   contacted the person; Closed = no further action). **Assign to me** / **Unassign me** / **Take over**.
4. **Internal notes**: type in **Add a note** and press **Add note**. The person who asked for prayer never sees notes.
5. Leadership only: **Make confidential (leadership only)** / **Share with the prayer team**, **Clear assignment**, and
   **Delete this request**.

Nobody can change the words a person wrote.

## 12. Testimonies

**Who:** Super Administrator, Ministry Administrator, Prayer Team.

Testimonies appear on the website only after a moderator approves them, and only if the author gave consent to publish.

1. **Testimonies** opens on **Awaiting review**. Open one with the row's button.
2. Check **Consent to publish**. If consent was **not given**, **Approve and publish** is unavailable: the database refuses it.
   You can still read it, keep it or reject it.
3. Optionally give it a **Title** (**Save title**).
4. Decide:
   - **Approve and publish**, then confirm: it appears on the Testimonies page, with the name shown the way the author chose.
   - **Reject with a reason**: write a **Reason for not publishing**; the author can see it in their dashboard, so be kind and
     specific.
   - **Delete** removes it.
5. Once approved you can tick **Feature on the homepage**, or press **Unpublish (archive)** to take it off the website.
   A rejected or archived testimony can be returned with **Move back to review**.

Moderators cannot edit the testimony's text, the name or the consent, and can remove (but not add or change) an attached photo
or video link.

## 13. Newsletter subscribers

**Who:** Super Administrator, Ministry Administrator.

People who asked to receive ministry updates.
- **Show**: Subscribed, Awaiting confirmation, Unsubscribed, Everyone. **Export CSV** to use the list.
- **Awaiting confirmation** means the person filled in the form but has not yet pressed the button in the confirmation email.
  They receive nothing until they do, and are removed automatically after about a month.
- **Unsubscribe** someone who asks you to. **Delete** removes their record entirely (use this if they ask for their details
  to be removed).
- You cannot subscribe, confirm or re-subscribe someone: only they can, from the website, with the link we email them.

### Ministry updates (sending an email to subscribers)

**Who:** Super Administrator, Ministry Administrator. **Where:** Ministry updates.

1. Type a **subject** and the **message**. The message is plain text: leave an empty line between paragraphs. Formatting,
   pictures and attachments are not supported, and web addresses appear exactly as typed. The greeting, the ministry footer
   and the unsubscribe link are added for you.
2. Under **Send to**, tick one or more groups: newsletter subscribers, members who chose ministry updates, members who chose
   event updates, partners who chose partnership updates. Someone in several groups gets one email. The page shows how many
   people will receive it.
3. Press **Review and send**, read the summary, then press **Send to N people**. Sending cannot be undone.

The emails go out over the next few minutes. **Sent updates** lists every update with who sent it, when, to how many people
and how delivery went ("not sent" means the person unsubscribed before their email went out). Only people who opted in
receive updates; every email has an unsubscribe link, and anyone who uses it is left out from then on.

## 14. Contact messages

**Who:** Super Administrator, Ministry Administrator.

1. **Contact messages** opens on **Needs attention** (new and in progress).
2. Open a message. **Reply by email** opens your own email program with the address and subject filled in.
3. Set **Status** (New, In progress, Resolved, Spam) and write **Notes for the team** (only staff who manage contact messages
   see them). Press **Save changes**.
4. **Delete** removes the message.

## 15. Partners and offers of support

**Partners** — **Who:** Super Administrator, Finance Manager.
A partner record is created when someone gives, or when a member chooses to partner from their dashboard.
- Filter by **Status**, **Category** and **Partner since**; **Export CSV**.
- Open a partner to see their details, total given, recurring gifts and giving history. You can change **Partner status**
  (Active, Paused, Inactive) and **Partnership category**. The status describes the relationship only; it does not change any
  recurring gift.

**Offers of support** — **Who:** Super Administrator, Ministry Administrator, Finance Manager.
Offers of volunteering, professional services, equipment, sponsorship and other practical help sent from the Partner page.
Open an offer to read it and set its status (New, Contacted, Accepted, Declined, Closed).

## 16. Donations

**Who:** Super Administrator, Finance Manager.

Every gift, as confirmed by the payment gateway (PayFast) or recorded by finance. **Card gifts become "Paid" only when PayFast
confirms them**, never because someone reached the thank-you page. Nobody can edit a payment record by hand.

- The **Status** filter starts on **Received (paid or refunded)**. Choose **All, including unpaid** or **Pending** / **Failed**
  to see gifts that were started but not paid. A pending gift usually means the giver left the payment page; it is harmless.
  After 7 days an unpaid gift is closed automatically and shown as **Cancelled** with **Never paid**; choose **Abandoned
  (never paid)** to list them. If PayFast confirms the payment later after all, the gift still becomes **Paid**.
- Other filters: **Paid from / to**, **Category**, **Project**, **Frequency**, **Method**. The box above the list shows the
  total received after refunds for the current filters. **Export CSV** downloads the list.
- Open a gift to see its details, the PayFast fee and net amount, and **Print receipt**.

### Record a bank transfer (EFT), deposit or cash
Use this only for money that has **already arrived** in the ministry's account.
1. **Record a bank transfer** → **How it was given**, **Date received**, **Amount**, **Partnership category**, optional
   **Project** and **Bank reference** (as on the bank statement; it stops the same transfer being recorded twice).
2. **Giver**: first and last name, and optional email, phone and country. Tick **Email a receipt to the giver** (needs an
   email), and the consent boxes only if the giver agreed.
3. **Review and record**, then confirm. The gift is recorded as paid with a receipt number.

### Record a refund
Refunds are **made in the PayFast dashboard** (for card gifts) or by bank transfer, and then **recorded here**. Recording does
not move any money.
1. Open the gift → **Record a refund**.
2. Enter the **Amount refunded** (part or all), the **Refund reference** from PayFast or the bank, and an optional **Internal note**.
3. Confirm. The giver is emailed. A full refund changes the gift to **Refunded**; a partial one keeps it **Paid** and shows
   **Partly refunded**.

## 17. Recurring giving

**Who:** Super Administrator, Finance Manager.

Monthly and annual gifts. Their status comes from PayFast.
- At the top: **Active recurring gifts**, **Payment problems (past due)**, **Cancellations waiting** (requested by givers, not
  yet confirmed by PayFast) and **Active monthly giving**.
- Filter by **Status** (including **Cancellation requested**), **Frequency**, **Category**, **Set up from / to**.
- Open a gift to see its payments.
- **Cancel this recurring gift** stops it at PayFast. Add a **Reason for cancelling** if useful (it is kept and included in
  the confirmation), then confirm. The giver is emailed. If PayFast cannot be reached, the gift stays as "cancellation
  requested"; try again later.

Givers with an account can cancel their own regular gift from **My giving**. Givers without an account have a **Stop my
regular gift** link in their receipt emails (it works for about six weeks after each monthly receipt); if they have lost
it, they contact the ministry and finance cancels it here. A monthly or annual gift that was started but never paid is
shown as **Cancelled** with **Never paid** (filter: **Abandoned (never paid)**).

When someone who gave without an account later creates one with the same email address and confirms it, their earlier
gifts appear in their **My giving** automatically.

## 18. Refunds

**Who:** Super Administrator, Finance Manager.

Refund requests that givers send from their **My giving** page.
1. **Refunds** shows open requests. Open one.
2. Choose **Approve refund** or decline it, with a **Note to the giver** (they can see it), and confirm.
3. After approving, make the refund in the PayFast dashboard or by bank transfer, then press **Record the refund** and fill in
   the reference. The giver is emailed and the request is marked processed.

### Payment notifications

**Who:** Super Administrator, Finance Manager.

PayFast tells the site about every payment with a notification. Almost all are applied to a gift within seconds. **Payment
notifications** lists the few that could not be: for example the amount paid differs from the gift, or no gift matches the
reference. Finance staff are emailed when one needs attention.

1. The list opens on **Open**. Each row says what went wrong. Press **Review**.
2. Read the explanation and the advice. **View the gift** opens the gift it belongs to, if one was found.
3. **Retry this notification** checks it with PayFast again and applies it. Use it when the cause has gone away (temporary
   problems are also retried automatically for 7 days). Retrying is safe: a gift is never marked paid twice.
4. If you dealt with it another way (for example you refunded the payment in the PayFast dashboard), write what was done under
   **What was done** and press **Mark as handled**. This only removes it from the open list; it changes no gift. Handled
   notifications stay under **Handled** with your note. A handled notification is never retried or applied afterwards, and
   this cannot be undone, so mark it only when you are sure.

## 19. Giving settings

**Who:** Super Administrator and Finance Manager (all four tabs); Ministry Administrator (Categories, and Bank details).

What givers can choose on the Partner and Give pages.
- **Categories** — the ways people can partner. **Add a category** / edit: name, web address, description (do not include
  figures the ministry has not confirmed), order, and **Offered on the website** (untick to retire it; past gifts keep their
  category).
- **Projects** — specific projects a giver can support. **Add a project**: name, web address, summary, description, optional
  image link, **Funding goal** (only a figure the ministry has confirmed), **Givers can choose this project**.
- **Suggested amounts** — the amount buttons on the Give page (givers can always type their own). **Add an amount**: amount,
  currency, which gifts it is **Offered for** (every kind, once-off, monthly or annual), label, order, and **Pre-select this
  amount**. **Remove** takes one away.
- **Bank details** — the EFT details on the Give page: **Bank**, **Account name**, **Account number**, **Branch code**,
  **Reference to use**, and **Show these bank details on the Give page**. **Save bank details**, then confirm. Only Ministry and
  Super Administrators can edit these; finance can see them. They are hidden from givers until the box is ticked. When a
  transfer arrives, record it under Donations (section 16).

## 20. Staff roles

**Who:** Super Administrator only.

### Invite someone who has no account
1. **Staff roles → Invite someone by email**: type their **Email address**, optionally their name, and choose the **Role to
   grant** (or **No staff role (member only)**). Press **Review invitation**, check the details and confirm **Send invitation**.
2. They receive an email with a link. Opening it takes them to the website, where they choose their own password and agree
   to the privacy policy. You never see or set their password.
3. **Invitations** lists everyone invited: **Waiting for them to accept** or **Accepted** with the date. If the link has
   expired or the email was lost, press **Send again**. Links work once.
   A role you chose is only given if the person accepts within 7 days of the last time the invitation was sent. After
   that the list says **Lapsed: send again to renew**; if they confirm their address later without a new invitation, they
   become an ordinary member and you can grant the role under **Grant a role**.
4. To take back an invitation, remove the role under **Current staff**: the link then only creates an ordinary member account.

An address that already has an account cannot be invited; use **Grant a role** below. If the address belongs to an account
that was registered but never confirmed, ask the person to finish signing up first.

### Give access to someone who has an account
1. The person creates a free account on the website and confirms their email.
2. **Staff roles → Grant a role**: type **Their account email**, choose the **Role**, press **Find account**, and confirm
   **Grant role**. If no account uses that address, invite them by email instead (above). They see the new menu items the next time they open the panel.

### Remove access
Under **Current staff**, press the remove button next to the role (for example "Remove Prayer Team from …") and confirm
**Remove role**. Removing your own role takes effect straight away.

Give each person the smallest role that covers their work. Keep at least two Super Administrators; the last one cannot be
removed. Changes to roles appear in the Dashboard's recent activity for Super Administrators.

## 21. What the panel cannot do (yet)

- Send formatted newsletters (pictures, layouts, attachments), schedule an update for later, or recall one after sending.
  Ministry updates are plain text and go out straight away.
- Send refunds to PayFast. Refunds are made in the PayFast dashboard and then recorded here.
- Edit what people wrote in prayer requests, testimonies or contact messages.
- Create ordinary member accounts for people. Members sign up themselves; only staff can be invited (§20).

The full list is in `docs/KNOWN-LIMITATIONS.md`.

## 22. Looking after people's information

- Prayer requests and testimonies can reveal health, faith and family matters. Read them only for prayer and care, never
  copy them elsewhere, and respect **No follow-up**.
- Exported files (members, subscribers, donations, registrations) contain personal information: store them only on ministry
  devices, share them only with people who need them, and delete them when done.
- Never share your password or sign in on someone else's behalf. Sign out on shared computers.
- If someone asks what information the ministry holds about them, or to have it removed, pass the request to the ministry's
  Information Officer named in the privacy policy.
