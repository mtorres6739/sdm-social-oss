# Set up Zernio

SDM Social is the workspace where you plan, review and approve. [Zernio](https://zernio.com) is the service that connects to the social networks and publishes. **You need a Zernio account to work with real posts.** Without one, you can use the practice client only.

This project is independent. It isn't made, endorsed or supported by Zernio.

## What it costs

You pay Zernio directly. SDM Social is free. As of December 2026, Zernio charges per connected social account: the first two are free, then $6 a month each for accounts 3 to 10, with lower rates above that. X also charges for each API call. Check [Zernio's pricing](https://docs.zernio.com/pricing) before you connect a lot of accounts.

## 1. Prepare Zernio

1. [Create a Zernio account](https://zernio.com).
2. In its dashboard, **create one profile for each client**. Use the business's real name; it becomes the client's name in SDM Social. New accounts start with a profile called "Default". Rename it for your own agency, or it will appear as a client named Default.
3. **Set each profile's time zone.** SDM Social plans that client's posts in it. Profiles without one use `AGENCY_TIME_ZONE`, or UTC.
4. **Connect each client's social accounts** inside their own profile. If the client has to sign in themselves, skip this and send them an invitation in step 3 below.

## 2. Connect SDM Social

1. Open **Settings** and set an agency password of at least 12 characters, if you haven't already.
2. Under **Agency integrations**, choose **Connect Zernio**. Sign in and approve access.
3. Choose **Review sync impact**, check the summary, then confirm. This imports your profiles, accounts and posts. It doesn't publish or change anything in Zernio.
4. Open **Clients**. You should see one client for each profile.

Sign-in needs `https`, or `localhost` on your own computer.

**Using an API key instead:** in Zernio, open **API keys** and create a key with read and write access to every profile you want to manage. Paste it under **Use API keys instead**, or set `ZERNIO_API_KEY`.

## 3. Invite a client to connect accounts

Choose the client, open **Social accounts** and create an invitation for each network. Send the client their link. They sign in on Zernio's page and never share a password with you. Afterward, run **Review sync impact** again to bring the new account in.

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

- **A client is missing.** Check that they have a profile in Zernio, then sync again.
- **"Reconnect" beside an account.** The network ended the sign-in. Reconnect it in Zernio, then sync.
- **A client is paused.** Two records might belong to the same business. Choose **Review match** and confirm the right one.
- **A post failed.** Open it in Zernio to see the network's reason. SDM Social shows that it failed but not why.
- **You changed the agency password.** Connect Zernio again.
