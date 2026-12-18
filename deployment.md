# Deploying PageBell on AWS Free Tier (with Namecheap Domain & HTTPS)

Personal deployment notes for hosting PageBell on an **AWS Free Tier EC2** Ubuntu instance and serving it over HTTPS using a Namecheap domain and Caddy.

## Step 1: Launch an AWS Free Tier EC2 Instance

1. Sign in to the AWS Console and go to **EC2 → Instances → Launch instance**.
2. Name it `pagebell` and choose **Ubuntu Server 24.04 LTS** (or 22.04 LTS), 64-bit (x86).
3. Under **Instance type**, select **`t2.micro`** or **`t3.micro`** (Free Tier eligible, 1 GB RAM).
4. Under **Key pair (login)**, create/download a `.pem` key pair (for example `pagebell-aws.pem`).
5. Under **Network settings → Firewall (security groups)**, allow:
   - **SSH (TCP 22)** — Source: **My IP**
   - **HTTP (TCP 80)** — Source: **Anywhere (`0.0.0.0/0`)**
   - **HTTPS (TCP 443)** — Source: **Anywhere (`0.0.0.0/0`)**
6. Under **Configure storage**, set **20 GiB gp3** (Free Tier includes up to 30 GB EBS).
7. Click **Launch instance**.
8. *(Recommended)* Go to **EC2 → Network & Security → Elastic IPs → Allocate Elastic IP address**, then **Actions → Associate Elastic IP address** with your `pagebell` instance so the IP does not change if you reboot or stop/start it.

## Step 2: Point Your Namecheap Domain to the EC2 IP

1. Copy the instance's **Public IPv4 address** (or Elastic IP) from the EC2 console.
2. In Namecheap, go to **Domain List → Manage → Advanced DNS**.
3. Add an **A Record** for the PageBell dashboard & widget:
   - **Type:** `A Record` | **Host:** `@` (or `chat`) | **Value:** `<YOUR_EC2_PUBLIC_IP>` | **TTL:** `Automatic`
4. *(Optional)* Add a second **A Record** if you also want to expose the sample shop on a subdomain:
   - **Type:** `A Record` | **Host:** `shop` | **Value:** `<YOUR_EC2_PUBLIC_IP>` | **TTL:** `Automatic`

## Step 3: Add Swap, Install Docker, and Install Caddy

Connect to your EC2 instance via SSH:

```bash
chmod 400 path/to/pagebell-aws.pem
ssh -i path/to/pagebell-aws.pem ubuntu@<YOUR_EC2_PUBLIC_IP>
```

1. **Add a 2 GB swap file** (required on 1 GB `t2.micro`/`t3.micro` instances so `next build` inside Docker does not run out of memory):

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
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

## Step 4: Upload, Configure, and Start PageBell

From your local machine, upload the release zip:

```bash
scp -i path/to/pagebell-aws.pem dist/pagebell-v1.0.0.zip ubuntu@<YOUR_EC2_PUBLIC_IP>:~/
```

Then on the EC2 instance:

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

## Step 5: Enable HTTPS with Caddy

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

## Step 6: Embed on Your Live Websites

1. Open `https://yourdomain.com` and sign in with `OWNER_EMAIL` and `OWNER_PASSWORD`.
2. Go to **Settings → Allowed Websites** and add every website origin where you will embed the widget (for example `https://shop.yourdomain.com` or `https://myothersite.com`).
3. Copy the embed script from **Settings** and paste it before `</body>` on your site:

```html
<script defer src="https://yourdomain.com/widget.js" data-site="alder"></script>
```

*(If you expose the included sample shop at `https://shop.yourdomain.com`, update the `<script>` tag in `sample/shop/index.html` from `http://localhost:3000/widget.js` to `https://yourdomain.com/widget.js` and run `docker compose up --build -d shop`.)*
