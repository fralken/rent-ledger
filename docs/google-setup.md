# Google setup

Done once, by one of the two users, at <https://console.cloud.google.com>. It is free.
Google may rename menus: look for the closest match.

1. **Project.** Create a project called `rent-ledger`. Copy its **project number**: it is
   `VITE_GOOGLE_APP_ID`.
2. **APIs.** In **APIs & Services > Library**, enable **Google Drive API**, **Google Picker API**
   and **Gmail API**.
3. **Consent screen.** In **Google Auth Platform**, choose **External** as the audience, and give
   the app a name and a contact address.
4. **Test users.** Under **Audience**, add both users' Google accounts, and the mailbox that
   receives the bills if it is a different one. If that mailbox changes, add the new one here.
5. **Scopes.** Under **Data Access**, add `.../auth/drive.file` and `.../auth/gmail.readonly`.
6. **OAuth client.** Under **Clients**, create one of type **Web application**. Authorised
   JavaScript origins, without a path:
   - `http://localhost:5173`
   - `http://localhost:4173`
   - `https://<github-user>.github.io`

   Copy the client ID: it is `VITE_GOOGLE_CLIENT_ID`. The app does not use the client secret:
   never put it in the repository.
7. **API key.** In **APIs & Services > Credentials**, create an API key. It is
   `VITE_GOOGLE_API_KEY`.
   - **API restrictions**: only **Google Picker API**. Do not add Drive or Gmail: for those the
     app uses the signed-in user's access, not the key.
   - **Application restrictions**: **None**. With a website restriction, the file window failed
     with "The API developer key is invalid", even with the right addresses in the list.

   Changes to a key can take several minutes to apply.

## Where the values go

- On your computer: copy `.env.example` to `.env.local` and fill it in.
- For the published app: in the GitHub repository, **Settings > Secrets and variables > Actions >
  Variables**, with the same names. The build reads them, so set them before pushing.

The three values are visible in the published app by design. Sign-in works only from the authorised
origins and only for the test users. The key alone can open the file window, but no file: someone
who copies it could at most use up the project's quota.

## The warning at first sign-in

Google says it has not verified the app. That is expected for a private app: only the accounts in
the test user list can continue.

## Sharing the database

1. The first user creates the database in the app. A folder appears in their Drive.
2. In Drive, they share that folder with the other user as **Editor**.
3. The other user chooses "Apri un database esistente" and selects the two files, together or one
   at a time. Selecting the folder is not enough: Google gives the app access file by file.

Google remembers the choice for the account. On other devices with the same account, "Apri un
database esistente" finds the database without asking. If the account has more than one, the app
asks which files to use.
