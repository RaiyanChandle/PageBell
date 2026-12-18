# PageBell

**Version 1.0.0 | Self-hosted AI customer support for small businesses**

PageBell is an AI-powered customer support platform that you can install on your own server and connect to your website.

It helps businesses answer customer questions using their own FAQs, documents, and policies. Instead of making up answers, PageBell searches your business knowledge and provides answers with references to the original source.

If PageBell cannot find a reliable answer, it allows the customer to talk to a real person.

### How PageBell works

- **Owner Console:** Manage customer conversations, business knowledge, settings, and AI usage.
- **Chat Widget:** A small chat window that can be added to any authorized website.
- **Local Database:** Stores conversations, articles, and settings using SQLite.
- **Local Search:** Uses `Xenova/all-MiniLM-L6-v2` to find relevant information from business documents.
- **AI Answers:** Uses Google Gemini (`gemini-3.5-flash-lite`) to generate answers based on the information found.

Your business data is stored on your own server. Only the current customer question and relevant published information are sent to Google Gemini to generate an answer.

---

## 1. System Requirements

Before installing PageBell, make sure you have the following:

| Requirement | Details |
|---|---|
| Docker | Tested with Docker Engine 29.8.0 |
| Docker Compose | Tested with v5.5.1 |
| Operating System | Windows, Linux, or macOS |
| RAM | At least 2 GB recommended |
| Disk Space | Approximately 2.5 GB |
| Internet | Required for Google Gemini API |
| API Key | Google Gemini API key |

### Ports used by PageBell

| Port | Purpose |
|---|---|
| 3000 | Owner console, API, and chat widget |
| 8080 | Sample business website |
| 8081 | Optional website for testing |

Make sure these ports are not being used by another application.

### Get a Gemini API key

1. Visit https://aistudio.google.com/apikey.
2. Sign in with your Google account.
3. Create an API key.
4. Keep the key somewhere safe. You will need it during installation.

Google Gemini API usage may incur charges depending on your API plan and usage.

Review the [Gemini API Terms](https://ai.google.dev/gemini-api/terms) before using PageBell in production.

---

## 2. Installation and Setup

### Step 1: Extract the project

Extract the `pagebell-v1.0.0.zip` file and open a terminal inside the extracted `pagebell-v1.0.0` folder.

### Step 2: Create the environment file

PageBell includes a `.env.example` file containing the required configuration.

Create a copy of this file named `.env`.

**Windows PowerShell:**

```powershell
Copy-Item .env.example .env
```

**Linux or macOS:**

```bash
cp .env.example .env
```

### Step 3: Generate an application secret

Run the following command:

```bash
docker run --rm node:22-bookworm-slim node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

This generates a random 64-character secret that PageBell uses for application security.

Copy the generated value.

### Step 4: Configure the environment variables

Open the `.env` file in a text editor and fill in the following values:

| Variable | Description |
|---|---|
| `OWNER_EMAIL` | Email address used to sign in to the owner console |
| `OWNER_PASSWORD` | Password used to sign in |
| `APP_SECRET` | Secret generated in the previous step |
| `GEMINI_API_KEY` | Your Google Gemini API key |
| `SEED_SAMPLE` | Whether to load sample business data |
| `RETRIEVAL_MIN_SCORE` | Minimum relevance score required when searching documents |

The owner password must contain between 14 and 128 characters. If it contains special characters such as `$`, wrap it in single quotes.

For testing, keep:

```env
SEED_SAMPLE=true
RETRIEVAL_MIN_SCORE=0.25
```

This loads a sample bicycle repair business called **Alder Bicycle Works**, allowing you to test PageBell without adding your own documents.

For a real business, set `SEED_SAMPLE=false` before starting PageBell with a fresh database volume.

**Important:** Never share your `.env` file or upload it to a public GitHub repository.

### Step 5: Start PageBell

First, check whether the Docker configuration is valid:

```bash
docker compose config --quiet
```

Then build and start the application:

```bash
docker compose up --build -d
```

The first startup may take some time because Docker needs to download dependencies and prepare the local AI search model.

Check whether everything is running:

```bash
docker compose ps -a
```

You should see the following services:

| Service | Expected Status | Purpose |
|---|---|---|
| `init` | Exited (0) | Prepares the database, creates the owner account, and indexes sample documents |
| `web` | Up (healthy) | Runs the owner console, widget, and API |
| `worker` | Up | Processes AI answers and indexes documents |
| `shop` | Up | Runs the sample business website |

It is normal for the `init` container to stop after completing its work. However, an exit code other than `0` indicates an error.

### Step 6: Check application health

Run:

```bash
curl http://localhost:3000/health/live
curl http://localhost:3000/health/ready
```

To view recent application logs:

```bash
docker compose logs --tail=50 init web worker
```

---

## 3. Accessing PageBell

Once the application is running, open the following URLs in your browser:

| Application | URL |
|---|---|
| Owner Console | http://localhost:3000 |
| Sample Business Website | http://127.0.0.1:8080 |

Sign in to the owner console using the email and password configured in your `.env` file.

---

## 4. Testing the AI Chat Widget

Open the sample business website at http://127.0.0.1:8080 and click the chat button.

The sample website represents a bicycle repair shop with five preloaded knowledge articles.

Try asking the following questions:

### Test 1: Answer from business information

**Question:** What do you charge to fix a puncture?

**Expected result:** PageBell answers that the service costs $18 and references the Service Prices article.

### Test 2: Answer from a PDF document

**Question:** Can a friend pick up my repaired bike?

**Expected result:** PageBell explains the blue claim ticket policy and references Page 2 of the Repair Policies PDF.

### Test 3: Question without available information

**Question:** How much does a replacement brake pad cost?

**Expected result:** PageBell explains that it does not have enough information to answer the question.

It offers the customer an option to talk to a real person and moves the conversation to the Waiting section of the owner inbox.

This demonstrates how PageBell avoids providing incorrect or invented business information.

---

## 5. Using the Owner Console

The owner console is where you manage your customer support system.

### Inbox

The Inbox allows you to manage customer conversations.

You can:

- View conversations that need human assistance.
- Search previous conversations.
- Read complete conversation histories.
- Take over a conversation from the AI.
- Send replies directly to customers.
- Return a conversation to AI support.
- Close completed conversations.

Human replies are delivered to the customer's chat widget in real time, normally within two seconds under the tested local setup.

### Knowledge

The Knowledge section contains the information PageBell uses to answer customer questions.

You can add:

- Frequently asked questions (FAQs).
- Plain text information.
- Business policies.
- Product and service information.
- Searchable PDF documents.

You can also update existing articles, inspect extracted PDF content, or retire outdated articles.

Only published knowledge is used to generate customer answers.

**PDF upload limits:**

| Requirement | Limit |
|---|---|
| Maximum file size | 10 MiB |
| Maximum pages | 50 pages |
| Maximum extracted text | 100,000 characters |

PDF documents must contain selectable text and must not be password-protected. Scanned documents containing only images are not supported.

### Usage

The Usage section helps you understand how PageBell is being used and how much AI usage may cost.

You can:

- Filter usage by date.
- View message counts.
- Compare AI, customer, and human messages.
- Monitor input and output token usage.
- View estimated API costs in USD.
- Identify questions that PageBell could not answer.
- Resolve or reopen knowledge gaps.

Knowledge gaps help you identify missing information that should be added to your business knowledge base.

### Settings

The Settings section allows you to customize PageBell for your business.

You can configure:

- Business name.
- Chat greeting message.
- Brand color.
- Chat widget position.
- Business timezone.
- Websites allowed to use the chat widget.

PageBell also checks whether your selected brand color meets the required 4.5:1 contrast ratio for readability.

You can copy the website integration code directly from this section.

---

## 6. Adding PageBell to Your Website

PageBell can be added to an existing website using a single script tag.

### Step 1: Authorize your website

Open the owner console and navigate to:

**Settings → Allowed website origins**

Add your website's origin and save the settings.

For example:

```text
https://example.com
```

An origin includes the protocol, hostname, and port when applicable.

PageBell only works on explicitly authorized websites. Wildcard origins are not supported.

### Step 2: Copy the integration code

Copy the embed code from the Settings page.

For a local installation, it looks like this:

```html
<script
  defer
  src="http://localhost:3000/widget.js"
  data-site="alder">
</script>
```

### Step 3: Add the code to your website

Paste the script just before the closing `</body>` tag in your website's HTML.

Reload your website. The PageBell chat button should appear.

For a publicly accessible website, use the HTTPS address of your deployed PageBell server instead of `localhost`.

### Content Security Policy (CSP)

If your website uses a Content Security Policy, allow the PageBell server address in the following directives:

- `script-src`
- `connect-src`

This allows your website to load the chat widget and communicate with the PageBell server.

---

## 7. Testing PageBell on Another Website

PageBell includes an optional second website that can be used to test website authorization.

Start it using:

```bash
docker compose --profile extra-host up -d extra-host
```

Open:

http://127.0.0.1:8081

Initially, the chat widget will not appear because the website has not been authorized.

Open the PageBell owner console, add `http://127.0.0.1:8081` to the allowed website origins, and save the settings.

Reload the website. The chat widget should now appear.

If you remove the website from the allowed origins, PageBell revokes its active visitor sessions and prevents the widget from appearing after a reload.

---

## 8. Adding PageBell to a Local HTML Website

If you have a separate website stored in another folder, you can connect it to PageBell.

### Step 1: Start a local web server

Open a terminal inside your website folder and run:

```bash
python -m http.server 8090
```

Alternatively, if you have Node.js installed:

```bash
npx http-server -p 8090
```

### Step 2: Authorize the website

Open the PageBell owner console and add:

```text
http://localhost:8090
```

Save the settings.

### Step 3: Add the widget script

Add the following code before the closing `</body>` tag in your HTML file:

```html
<script
  defer
  src="http://localhost:3000/widget.js"
  data-site="alder">
</script>
```

### Step 4: Open the website

Visit http://localhost:8090 in your browser.

The PageBell chat widget should now appear.

**Note:** Do not open the HTML file directly by double-clicking it. PageBell requires the website to be served over HTTP or HTTPS.

Also, `localhost` and `127.0.0.1` are treated as different origins. Make sure the address you authorize matches the address opened in your browser.

---

## 9. Backing Up and Restoring Data

PageBell stores business information, conversations, and settings in a local SQLite database.

Regular backups are recommended to prevent data loss.

### Creating a backup

Run:

```bash
docker compose exec web npx tsx scripts/backup.ts /data/backup.sqlite
```

Copy the backup from the container to your computer:

```bash
docker compose cp web:/data/backup.sqlite ./pagebell-backup.sqlite
```

A file named `pagebell-backup.sqlite` will be created in your project folder.

The backup script creates a consistent database backup, including committed data managed through SQLite's write-ahead log (WAL).

Keep this file in a safe and private location.

### Restoring a backup

Copy the backup into the container:

```bash
docker compose cp ./pagebell-backup.sqlite web:/data/restore.sqlite
```

Run the restore script:

```bash
docker compose exec web npx tsx scripts/restore.ts /data/restore.sqlite
```

Before restoring, create a backup of your current database and perform the operation during a maintenance window to avoid interrupting active customer conversations.

---

## 10. Changing Credentials

### Changing the owner password

Changing `OWNER_PASSWORD` in the `.env` file will not change the password of an existing owner account.

To reset your password, run:

```bash
docker compose exec -it web npx tsx scripts/reset-password.ts owner@example.com
```

Replace `owner@example.com` with your registered email address.

The script allows you to enter a new password privately and invalidates existing owner sessions.

### Changing the Gemini API key

Open the `.env` file and update:

```env
GEMINI_API_KEY=your_new_api_key
```

Then recreate the worker:

```bash
docker compose up -d worker
```

### Changing the application secret

Generate a new secret and update `APP_SECRET` in the `.env` file.

Recreate the services so they use the new configuration.

Changing the application secret invalidates existing owner sessions and resets rate-limit counters.

---

## 11. Deploying PageBell in Production

Before making PageBell publicly available, complete the following checklist.

- [ ] Deploy PageBell on a server with sufficient RAM and disk space.
- [ ] Configure a domain or subdomain for PageBell.
- [ ] Set up HTTPS using an SSL certificate.
- [ ] Update `APP_ORIGIN` to the public HTTPS address.
- [ ] Configure a reverse proxy such as Nginx.
- [ ] Disable reverse proxy buffering for real-time messages.
- [ ] Configure sufficiently long read timeouts for SSE connections.
- [ ] Keep internal Docker ports protected from public access.
- [ ] Use a strong owner password and application secret.
- [ ] Protect the `.env` file and database volume.
- [ ] Disable sample data when creating a fresh production database.
- [ ] Add your actual business knowledge.
- [ ] Authorize only trusted website origins.
- [ ] Monitor Gemini API usage and costs.
- [ ] Create regular database backups.
- [ ] Inform customers about how their data is processed.

### Reverse proxy configuration

PageBell uses Server-Sent Events (SSE) to deliver real-time messages.

If you are using Nginx, disable proxy buffering for the event-stream endpoints:

```nginx
proxy_buffering off;
```

The application can also use the following response header:

```text
X-Accel-Buffering: no
```

Configure appropriate read timeouts and disable response compression for these event streams if it causes messages to be delayed.

### Customer privacy

Inform customers that their questions and relevant business information may be processed by Google Gemini.

Conversation histories are stored locally on your PageBell server until removed.

---

## 12. Stopping and Removing PageBell

### Stop PageBell temporarily

To stop all containers without deleting your business data:

```bash
docker compose down
```

To start PageBell again:

```bash
docker compose up -d
```

Your existing conversations, knowledge articles, and settings will remain available.

### Completely remove PageBell

If you no longer want to use PageBell:

1. Remove the PageBell script from all connected websites.
2. Create a backup of your database.
3. Run the following command:

```bash
docker compose down --volumes
```

4. Delete the local `.env` file.
5. Revoke unused Gemini API keys from Google AI Studio.

**Warning:** The `--volumes` option permanently deletes the stored database, including conversations, knowledge articles, and business settings.

Only use this command if you want to remove all stored PageBell data.

---

## 13. Troubleshooting

### The chat widget is not appearing

Check the following:

- Is PageBell running?
- Is your website added to the allowed origins?
- Does the website address exactly match the authorized origin?
- Is the widget script using the correct PageBell server address?
- Is your website's Content Security Policy blocking the widget?

You can also check:

```bash
curl http://localhost:3000/health/live
```

### Unable to sign in to the owner console

Check the initialization logs:

```bash
docker compose logs init
```

Look for the `bootstrap.complete` message.

Make sure the email and password are correct and that `APP_ORIGIN` matches the address you are using in your browser.

If necessary, use the password reset command.

### AI is not providing relevant answers

Check whether:

- The knowledge articles are published.
- The required information exists in the knowledge base.
- The worker is running correctly.
- `RETRIEVAL_MIN_SCORE` is set to `0.25` for the sample setup.

Open:

http://localhost:3000/health/ready

Check whether `workerFresh` is `true`.

### PDF upload is failing

Make sure the PDF:

- Is not password-protected or encrypted.
- Contains selectable text.
- Is no larger than 10 MiB.
- Contains no more than 50 pages.
- Contains no more than 100,000 extracted characters.

### Messages arrive late or all at once

If PageBell is deployed behind a reverse proxy, disable response buffering and problematic compression for:

```text
/api/widget/*/events
/api/owner/events
```

These endpoints require continuous connections to deliver real-time messages.

### Gemini AI is not working

Check whether:

- The Gemini API key is valid.
- Your API usage quota has not been exceeded.
- The server has internet access.
- The worker is running.

View the worker logs:

```bash
docker compose logs worker
```

You can also check the authenticated owner status endpoint:

```text
GET /api/owner/status
```

Even if Google Gemini is temporarily unavailable, the human customer support feature remains usable.

---

## 14. Developer Setup (Without Docker)

Developers who want to modify, test, or build PageBell locally can use the following commands with Node.js and npm installed.

### Install dependencies

```bash
npm ci
```

### Check TypeScript errors

```bash
npm run typecheck
```

### Check code quality

```bash
npm run lint
```

### Run automated tests

```bash
npm test
```

### Build the application

```bash
npm run build
```

### Generate a release package

```bash
npm run release
```

---

## About PageBell

PageBell is designed for small businesses that want reliable AI-powered customer support without giving up control of their business data.

It combines knowledge-based AI answers, source references, human assistance, website integration, and transparent AI usage tracking in a single self-hosted application.

**Your website. Your knowledge. Your customer support.**
