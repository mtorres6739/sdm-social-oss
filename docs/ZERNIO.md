# Set up Zernio

SDM Social is the workspace where you plan, review and approve. [Zernio](https://zernio.com) is the service that connects to the social networks and publishes. **You need a Zernio account to work with real posts.** Without one, you can use the practice client only.

This project is independent. It isn't made, endorsed or supported by Zernio.

## What it costs

You pay Zernio directly. SDM Social is free. As of December 2026, Zernio charges per connected social account: the first two are free, then $6 a month each for accounts 3 to 10, with lower rates above that. X also charges for each API call. Check [Zernio's pricing](https://docs.zernio.com/pricing) before you connect a lot of accounts.

## 1. Connect SDM Social to Zernio

1. [Create a Zernio account](https://zernio.com) if you don't have one.
2. In SDM Social, open **Dashboard**. **Connect your own accounts** shows the next step.
3. Set an agency password of at least 12 characters.
4. Choose **Connect Zernio**, sign in and approve access.

Sign-in needs `https`, or `localhost` on your own computer.

**Using an API key instead:** in Zernio, open **API keys** and create a key with read and write access to every profile you want to manage. Allow it to create profiles if you want to add clients from SDM Social. Paste it in **Settings** under **Use API keys instead**, or set `ZERNIO_API_KEY`.

## 2. Add your clients

**Starting fresh:** choose **Add client**, then enter the business name and time zone. SDM Social creates a free Zernio profile for them. If you're posting for your own business, add it as a client.

**Already using Zernio:** choose **Import from Zernio** (also called **Review sync impact**), check the summary and confirm. You get one client for each profile, with its accounts and posts. Importing doesn't publish or change anything in Zernio.

- New Zernio accounts start with a profile called "Default". Rename it in Zernio first, or it will appear as a client named Default.
- Each client's posts are planned in the time zone set on their Zernio profile. Profiles without one use `AGENCY_TIME_ZONE`, or UTC.
- Two clients can't have the same name, even if one ends in "LLC".

## 3. Connect social accounts

Choose the client, open **Social accounts** and pick a network. Then either:

- **Sign in myself:** a Zernio page opens in a new tab. Sign in and choose the page or account.
- **Create a link for the client:** copy it and send it to them. They sign in on Zernio's page, and never share a password with you.

Afterward, choose **Check for new accounts**. It updates only this client. To pick up removed or moved accounts, use **Review sync impact**.

## 4. Test before you rely on it

Use an account of your own, not a client's:

1. Create a post with a photo, choose one account and set a time at least 30 minutes away.
2. Approve it, then choose **Schedule** and confirm.
3. Check that it appears in Zernio with the right time, text and photo.
4. Choose **Unschedule**, and check that Zernio shows it as a draft.

## What SDM Social uses from Zernio

| Zernio feature                                                                       | In SDM Social                                          |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| Profiles, accounts and connection invitations                                        | Yes                                                    |
| Import, create, schedule, unschedule and delete posts                                | Yes, with text and up to 10 photos                     |
| Photo upload                                                                         | Yes                                                    |
| Scheduling to Instagram, Facebook, LinkedIn, X, Threads, Bluesky and Google Business | Yes                                                    |
| Scheduling to TikTok, Pinterest, YouTube and Snapchat                                | Plan and review only. Create the final post in Zernio. |
| Video, Stories and Reels                                                             | Plan and review only                                   |
| Reach, engagement and best times to post                                             | Not yet                                                |
| Posts published outside Zernio                                                       | Not yet                                                |
| Comments, messages and reviews                                                       | Not yet                                                |
| Automatic updates through webhooks                                                   | Not yet. Choose **Review sync impact** to refresh.     |
| First comments, threads, polls, tags and other network options                       | Not yet                                                |
| Ads, email, phone, WhatsApp, stores and automations                                  | Not planned                                            |

## If something goes wrong

- **A new account doesn't appear.** Finish every step on Zernio's page, then choose **Check for new accounts** again.
- **"A profile with this name already exists."** The client is already in Zernio. Choose **Review sync impact** to import them.
- **A client is missing.** Check that they have a profile in Zernio, then choose **Review sync impact**.
- **"Reconnect" beside an account.** The network ended the sign-in. Reconnect it in Zernio, then sync.
- **A client is paused.** Two records might belong to the same business. Choose **Review match** and confirm the right one. If you don't use ZUOPS, give the two profiles clearly different names in Zernio, then sync again.
- **A post says "Confirming".** Zernio's answer got lost, so the post is locked to avoid sending it twice. Open it and choose **Check Zernio**. If Zernio has it, SDM Social links to it. If not, it unlocks after a few minutes.
- **A post failed.** Open it in Zernio to see the network's reason. SDM Social shows that it failed but not why.
- **You changed the agency password.** Connect Zernio again.
