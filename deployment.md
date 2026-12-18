# Deploying PageBell on Oracle Cloud Free Tier (with Namecheap Domain & HTTPS)

Personal deployment notes for hosting PageBell on an Oracle Cloud Infrastructure (OCI) **Always Free** Ubuntu VM and serving it over HTTPS using a Namecheap domain and Caddy.

## Step 1: Create an Always Free Oracle Cloud VM

1. Sign in to the Oracle Cloud Console and go to **Compute → Instances → Create Instance**.
2. Choose **Ubuntu 22.04 LTS** or **24.04 LTS**.
3. Choose an Always Free shape:
   - **Recommended:** `VM.Standard.A1.Flex` (Ampere ARM) with **2 OCPUs and 12 GB RAM** (plenty of memory for building the Docker image and running local MiniLM embeddings).
4. Download the generated **SSH private key** (`ssh-key-*.key`) and note the instance's **Public IPv4 address** once it enters the `Running` state.

## Step 2: Open Ports 80 and 443 in OCI Security List

1. Open your instance details page and click its **Subnet** under **Primary VNIC**.
2. Open the **Default Security List** → **Add Ingress Rules**.
3. Add two rules:
   - **HTTP:** Source CIDR `0.0.0.0/0`, IP Protocol `TCP`, Destination Port Range `80`
   - **HTTPS:** Source CIDR `0.0.0.0/0`, IP Protocol `TCP`, Destination Port Range `443`

## Step 3: Point Your Namecheap Domain to the VM

1. In Namecheap, go to **Domain List → Manage → Advanced DNS**.
2. Add an **A Record** for the PageBell dashboard & widget:
   - **Type:** `A Record` | **Host:** `@` (or `chat`) | **Value:** `<YOUR_OCI_PUBLIC_IP>` | **TTL:** `Automatic`
3. *(Optional)* Add a second **A Record** if you also want to expose the sample shop on a subdomain:
   - **Type:** `A Record` | **Host:** `shop` | **Value:** `<YOUR_OCI_PUBLIC_IP>` | **TTL:** `Automatic`

## Step 4: Configure the Ubuntu Firewall, Docker, and Caddy

Connect to your VM via SSH:

```bash
chmod 600 path/to/ssh-key.key
ssh -i path/to/ssh-key.key ubuntu@<YOUR_OCI_PUBLIC_IP>
```

1. **Allow ports 80 and 443 in Ubuntu's `iptables`** (Oracle Ubuntu images block these locally by default):

```bash
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

2. **Install Docker and Docker Compose:**

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
```

Log out (`exit`) and SSH back in so your user can run `docker` without `sudo`.

3. **Install Caddy** (handles free automatic Let's Encrypt HTTPS certificates):

```bash
sudo apt-get update
sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl unzip
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt-get update
sudo apt-get install -y caddy
```

## Step 5: Upload, Configure, and Start PageBell

From your local machine, upload the release zip:

```bash
scp -i path/to/ssh-key.key dist/pagebell-v1.0.0.zip ubuntu@<YOUR_OCI_PUBLIC_IP>:~/
```

Then on the Oracle Cloud VM:

```bash
unzip pagebell-v1.0.0.zip
cd pagebell-v1.0.0
cp .env.example .env
```

Edit `.env` (`nano .env`) and set your production values:

```env
APP_ORIGIN=https://yourdomain.com
SAMPLE_ORIGIN=https://shop.yourdomain.com
SEED_SAMPLE=true
SITE_TIMEZONE=America/Los_Angeles
OWNER_EMAIL=you@yourdomain.com
OWNER_PASSWORD=use-a-strong-password-here
APP_SECRET=<run: openssl rand -hex 32>
GEMINI_API_KEY=<your-gemini-api-key>
GEMINI_BASE_URL=https://generativelanguage.googleapis.com/v1beta
GEMINI_MODEL=gemini-3.5-flash-lite
```

*(If you are using a subdomain like `chat.yourdomain.com`, set `APP_ORIGIN=https://chat.yourdomain.com`.)*

Start the PageBell containers:

```bash
docker compose up --build -d
```

Verify the services are healthy:

```bash
docker compose ps
curl -s http://127.0.0.1:3000/health/ready
```

## Step 6: Enable HTTPS with Caddy

Replace `/etc/caddy/Caddyfile`:

```bash
sudo tee /etc/caddy/Caddyfile > /dev/null <<'EOF'
yourdomain.com {
  reverse_proxy 127.0.0.1:3000
}

shop.yourdomain.com {
  reverse_proxy 127.0.0.1:8080
}
EOF
sudo systemctl reload caddy
```

## Step 7: Embed on Your Live Websites

1. Open `https://yourdomain.com` and sign in with `OWNER_EMAIL` and `OWNER_PASSWORD`.
2. Go to **Settings → Allowed Websites** and add every website origin where you will embed the widget (for example `https://shop.yourdomain.com` or `https://myothersite.com`).
3. Copy the embed script from **Settings** and paste it before `</body>` on your site:

```html
<script defer src="https://yourdomain.com/widget.js" data-site="alder"></script>
```

*(If you expose the included sample shop at `https://shop.yourdomain.com`, update the `<script>` tag in `sample/shop/index.html` from `http://localhost:3000/widget.js` to `https://yourdomain.com/widget.js` and run `docker compose up --build -d shop`.)*
