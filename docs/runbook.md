# Runbook

How to set EVE Hauler up, keep it running and fix it.

| Part          | Runs on                          | Gets there by                       |
| ------------- | -------------------------------- | ----------------------------------- |
| Site, Worker  | Cloudflare Workers               | the **Deploy** workflow on GitHub   |
| Price files   | Cloudflare R2, `evehauler-prices` | the refresh job                    |
| Refresh job   | a Raspberry Pi 3, in Docker      | commands on the server              |
| Alerts        | a private Discord channel        | the Worker, every 5 minutes         |

"The server" below means whichever machine runs the refresh job.

Keys live in three places only: `/etc/evehauler/refresh.env` on the server, the `production` environment's secrets on GitHub, and the Worker's secrets on Cloudflare. Never put one in the repository, a message or a screenshot.

## First-time setup

Commands that start with `npx wrangler` run on your own computer, from `apps/worker`, after `npm ci` and `npx wrangler login`.

### 1. Cloudflare

1. Create an account or use one you have, and turn on R2. It may ask for a payment card, though this site should stay far inside the free allowance.

   An account's free allowances are shared by everything in it: 100,000 Worker requests a day, 5 scheduled jobs (this site uses 1) and R2's storage. If one project uses up the day's requests, the others stop too until midnight UTC.

2. Create the bucket. Keep its public access off, because the Worker serves the files.

   ```bash
   npx wrangler r2 bucket create evehauler-prices
   ```

3. Under **R2 → Manage API tokens**, create an **Account API token** called `refresh-job` with **Object Read & Write**, applied to the `evehauler-prices` bucket only. Keep its access key ID, secret access key and S3 endpoint for the **Server** section.
4. Under **Notifications → Add → Budget Alert**, set an alert at $1 or the lowest amount allowed. This site should cost nothing, so any charge is worth knowing about. The alert covers the whole account, can arrive a day late, and doesn't stop usage or charges. See [Cloudflare's guide](https://developers.cloudflare.com/billing/manage/budget-alerts/).

   Cloudflare's guides don't mention an alert for getting close to R2's free allowance, so look at R2's usage after the first day and then about once a month. Each month 10 GB of storage, 1 million writes (Class A) and 10 million reads (Class B) are free. Expect under 1 GB and about 175,000 writes: each refresh of a hub writes its price file, its buy orders and the index, and lists the hub's folder, which also counts as a write.

5. Deploy once with your own login. This creates the `evehauler` Worker, which has to exist before a key can be limited to it. Run the first command in the main folder and the second in `apps/worker`.

   ```bash
   npm run build
   ```

   ```bash
   npx wrangler deploy
   ```

   The Worker has no address of its own, so the site can be opened once the domain is connected in the next step. It says that prices can't be loaded until the refresh job has run.

6. Connect the domain. `evehauler.com` is registered at Namecheap and uses Cloudflare's nameservers. In the `evehauler` Worker, open **Domains** and add `evehauler.com` as a custom domain. Cloudflare creates the DNS record and the certificate. If it says that a record already exists, delete the old one under the domain's **DNS → Records** first.

   To send `www` to the main address, add a proxied `A` record named `www` with the address `192.0.2.1`, which is only a placeholder. Then, under **Rules**, deploy the **Redirect from WWW to root** template.

7. See the visitor statistics. In the dashboard, open **Web Analytics** and choose `evehauler.com`. If it isn't there, add it and keep the automatic setup, because the site allows only the script that Cloudflare adds by itself. **Manage site** can leave out visitors from the EU or turn it off. If you turn it off, take the Privacy section on the About page out too.

### 2. Discord

1. Make a private channel, then **Edit channel → Integrations → Webhooks → New webhook**, and copy its address.
2. Give it to the Worker. Expect a "no prices found" alert within about 5 minutes, which shows that alerts work.

   ```bash
   npx wrangler secret put DISCORD_WEBHOOK_URL
   ```

Without this secret, the check fails with an error in the Worker's logs and no alert is sent.

### 3. GitHub

1. Under **Settings → Branches**, require the CI check before merging into `main`.
2. Under **Settings → Environments**, create `production`, and allow only the `main` branch to use it.
3. On Cloudflare, under **Manage account → Account API tokens**, create a token called `evehauler-deploy`. Set its scope to **Specified Workers**, choose only `evehauler`, and give it the **Editor** role. It can then update this Worker, but can't delete it or touch anything else in the account. See [Cloudflare's guide to these roles](https://developers.cloudflare.com/workers/authorization/workers/).
4. Add two secrets to the `production` environment: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

### 4. Server

The refresh job only makes outgoing connections, so the server needs no public address or open ports. It needs a 64-bit processor, 1 GB of memory and a connection that is always on. Visitors never reach it: if it stops, the site stays up with old prices, and Discord says so.

1. Prepare the machine, using **one** of these.

   **Raspberry Pi 3 at home.** A Pi 2 won't do, because most have a 32-bit processor and Node 26 has no container for those. Use a power supply made for the Pi, and a network cable if you can.

   In Raspberry Pi Imager, choose **Raspberry Pi OS Lite (64-bit)**. In its settings, set the hostname to `evehauler-pi`, choose a username, and turn on SSH with your public key only. Writing the card erases it. Start the Pi, wait a few minutes, and connect from the same network:

   ```bash
   ssh -i ~/.ssh/evehauler_server <username>@evehauler-pi.local
   ```

   `uname -m` should answer `aarch64`. If it says `armv7l`, the card has the 32-bit system.

   Raspberry Pi OS may ignore Docker's memory limits until this setting is on. The file must stay a single line.

   ```bash
   sudo cp /boot/firmware/cmdline.txt /boot/firmware/cmdline.txt.bak
   grep -q cgroup_enable=memory /boot/firmware/cmdline.txt || sudo sed -i '1 s/$/ cgroup_enable=memory cgroup_memory=1/' /boot/firmware/cmdline.txt
   cat /boot/firmware/cmdline.txt
   sudo reboot
   ```

   If the Pi doesn't start afterwards, put the card in another computer and replace `cmdline.txt` with `cmdline.txt.bak`.

   **Oracle's free server.** Choose Ubuntu 24.04 and the A1.Flex shape with **1 processor and 2 GB of memory**, not the full free 12 GB. Oracle may stop a free A1 server that it thinks is idle, which means processor, network **and** memory use all staying under 20% for 7 days. Check the memory graph after a week, and [Oracle's rules](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) again if you get a warning email. Give it your SSH public key and a public address so that you can sign in, and allow only SSH (port 22) in. Free servers are often out of capacity.

   **Any other Linux machine or virtual machine**, such as one on Proxmox. Use Ubuntu Server 24.04 with 1 processor, 2 GB of memory and a 20 GB disk.

2. Sign in, install updates and Docker, and turn off passwords for SSH.

   ```bash
   sudo apt update && sudo apt full-upgrade -y
   sudo apt install -y docker.io git unattended-upgrades
   sudo dpkg-reconfigure -plow unattended-upgrades
   echo 'PasswordAuthentication no' | sudo tee /etc/ssh/sshd_config.d/10-keys-only.conf
   sudo sshd -t && sudo systemctl reload ssh
   ```

   Open a second connection before you close the first, to be sure you can still get in.

   Then check that memory limits work. This should print nothing. If it prints `No memory limit support`, look at the Raspberry Pi setting in step 1 again.

   ```bash
   sudo docker info 2>&1 | grep -i 'no memory limit'
   ```

3. Create the settings file, readable only by the administrator.

   ```bash
   sudo install -d -m 700 /etc/evehauler
   sudo install -m 600 /dev/null /etc/evehauler/refresh.env
   sudo nano /etc/evehauler/refresh.env
   ```

   ```ini
   STORE=r2
   SITE_URL=https://evehauler.com
   R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
   R2_BUCKET=evehauler-prices
   R2_ACCESS_KEY_ID=
   R2_SECRET_ACCESS_KEY=
   ```

   `SITE_URL` is sent to ESI and EVE Ref so that they can see whose program is calling. Neither address has a slash at the end.

4. Get the code, then start the job as described next.

   ```bash
   sudo git clone https://github.com/herberholz89/evehauler.git /opt/evehauler
   ```

### 5. Start the refresh job

The same commands start it the first time and update it later. The first time, `docker stop` and `docker rm` say there is no such container, which is fine.

```bash
cd /opt/evehauler
sudo git pull
sudo docker build -f apps/refresh/Dockerfile -t evehauler-refresh .
sudo docker stop evehauler-refresh; sudo docker rm evehauler-refresh
sudo docker run -d --name evehauler-refresh \
  --restart unless-stopped --stop-timeout 60 --init \
  --env-file /etc/evehauler/refresh.env \
  -v evehauler-data:/data \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  --memory 650m --pids-limit 200 \
  --log-opt max-size=10m --log-opt max-file=5 \
  evehauler-refresh
```

The first refresh takes a few minutes, because it downloads 30 days of sales. On a Raspberry Pi 3, expect that and the build to take longer, perhaps 10 minutes or more each. After that, a round ends when ESI's newest orders are published, about every 5 minutes.

The job used up to 442 MB in a test with the 650 MB limit. If the job keeps restarting, run `sudo journalctl -k | grep -i 'out of memory'`. Any lines about `node` mean it ran out: raise the limit a little if the machine has memory to spare, or move the job.

`docker ps` should still show the job running after a restart of the server.

### 6. Deploy the site

If a release also changes the refresh job, update the job first with step 5, and wait for a round where all five hubs say `published`. Otherwise the site may look for files that aren't there yet.

On GitHub, open **Actions → Deploy → Run workflow** on `main`. It runs every check first and stops if one fails. Then open https://evehauler.com and plan a trip.

If Cloudflare refuses the token, check that its scope still names `evehauler`. Don't widen it to the whole account. You can always deploy with your own login, as in **Cloudflare** step 5.

## Settings of the refresh job

| Setting                                     | Meaning                                                             |
| ------------------------------------------- | ------------------------------------------------------------------- |
| `STORE`                                     | `r2` to publish, or `folder` to write to `DATA_DIR/public`          |
| `DATA_DIR`                                  | Where it keeps sales, game data and its state. `/data` in Docker    |
| `SITE_URL`                                  | The site's address. Needed with `r2`                                |
| `R2_ENDPOINT`, `R2_BUCKET`                  | Where to publish                                                    |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`  | The key that can reach only that bucket                             |

Adding `--once` refreshes each hub once and stops.

## Reading the logs

```bash
sudo docker logs --tail 5 evehauler-refresh
```

Each round of the five hubs writes one line:

```json
{"level":"info","startedAt":"…","hubs":{"jita":{"result":"published","orders":427247,"dataTime":"…"}},"seconds":46,"peakMemoryMb":387}
```

| Result      | Meaning                                                                    |
| ----------- | -------------------------------------------------------------------------- |
| `published` | New prices are live                                                        |
| `unchanged` | ESI had nothing newer                                                      |
| `failed`    | The old prices stay up. `reason` says why, and the next round tries again |

`"level":"error"` marks a round where any hub failed. `"level":"warn"` lines are about sales or game data, which can wait a day. To see only problems:

```bash
sudo docker logs --since 24h evehauler-refresh | grep -v '"level":"info"'
```

The Worker's logs are on Cloudflare, under **Workers → evehauler → Logs**.

## What each alert means

**"Prices are late: Jita (23 min old)."** That hub's prices are over 20 minutes old. Visitors see a warning. You are told once, not every 5 minutes.

1. Is it around 11:00 EVE time (UTC)? ESI goes down with the daily maintenance. Wait 30 minutes.
2. Can you connect to the server? If not, check its power and network. A Raspberry Pi that won't start again may need a new card.
3. `sudo docker ps -a` on the server. If the job isn't running, read its logs, then `sudo docker start evehauler-refresh`.
4. If it is running, look at the `reason` in the logs:

| Reason mentions                 | What to do                                                                          |
| ------------------------------- | ----------------------------------------------------------------------------------- |
| ESI, a timeout or a page        | Look for an ESI outage. It recovers by itself                                       |
| `answered 420` or `429`, or `ESI allowance` | It waits as long as ESI asks. Don't restart it, as that doesn't help                |
| `under 70% of the usual`, or `no orders` | The download looked incomplete, so it was refused. Act only if it goes on for hours |
| `R2 answered 401` or `403`      | The key is wrong or was removed. See **Replacing a leaked key**                     |
| `R2 answered 5…`                | Cloudflare has a problem. It recovers by itself                                     |

**"Prices are late: Jita (no prices found)."** `index.json` is missing, damaged or has no entry for that hub. Usual before the first refresh. Otherwise the next refresh writes it again, so check that the job is running.

**"Prices are up to date again: Jita."** Nothing to do.

**No alert, but the site shows old prices.** The check itself may be failing. Look in the Worker's logs for `DISCORD_WEBHOOK_URL is not set` or `Discord answered`.

## Undoing a bad change

**The site or Worker.** This puts back the version before the last one, within seconds. Then revert the change in the repository, or the next deployment brings it back.

```bash
npx wrangler rollback
```

**The refresh job.** Build an earlier version. `sudo git checkout main` returns to the newest later.

```bash
cd /opt/evehauler && sudo git log --oneline -10
sudo git checkout <commit>
```

Then repeat step 5 without `git pull`. A version from before "Sell right away" publishes no buy orders, so that choice says prices can't be loaded until the job is up to date again.

**Bad prices.** The last 12 versions of each hub are kept, which is about an hour. Each version is two files named after the time of their data, such as `2026-12-29T06-10-33Z.json` for the prices and `2026-12-29T06-10-33Z-buy.json` for the buy orders. Always change both together. Stop the job first, or it replaces your change.

1. `sudo docker stop evehauler-refresh`
2. On Cloudflare, open the bucket's `hubs/<hub>/` folder, and pick the last good version. Check that both of its files are there.
3. Fetch the index:

   ```bash
   npx wrangler r2 object get evehauler-prices/index.json --file index.json --remote
   ```

   Edit `index.json`. For that hub, set `file` to the price file, `buyFile` to the buy orders, both starting with `hubs/<hub>/`, and `dataTime` to the `dataTime` inside the price file. Save it, then put it back:

   ```bash
   npx wrangler r2 object put evehauler-prices/index.json --file index.json --content-type application/json --remote
   ```

4. Fix the cause before you start the job again. Visitors get the change within a minute, on their next plan.

## Moving the job to another machine

Any 64-bit machine with Docker and 1 GB of memory will do. Nothing has to be copied except the settings file.

1. Follow the **Server** section on the new machine, with the same `refresh.env`.
2. Stop the job on the old machine: `sudo docker stop evehauler-refresh`. Two at once would double the calls to ESI and could overwrite each other's index.
3. Start it on the new one, and check that every hub says `published`.
4. On the old machine, remove the job and its settings: `sudo docker rm evehauler-refresh && sudo rm /etc/evehauler/refresh.env`.

Moving takes a few minutes. Visitors keep the last prices meanwhile.

## Replacing a leaked key

Make the new key first, then remove the old one straight after.

| Key                      | How to replace it                                                                                                                      |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| R2 key on the server     | New token as in **Cloudflare** step 3, edit `refresh.env`, repeat step 5 (a restart alone keeps the old key), then delete the old token |
| Deploy token on GitHub   | New token as in **GitHub** step 3, replace the secret, run **Deploy**, then delete the old token                                      |
| Discord webhook          | Delete the webhook in Discord, create another, then `npx wrangler secret put DISCORD_WEBHOOK_URL`                                    |
| SSH key                  | Add the new public key to `~/.ssh/authorized_keys`, test it, then delete the old line                                                 |

If a key was ever committed, replace it even after removing it from the history.

## Testing the alerts

Stop the job for 25 minutes, then start it again. Expect one "Prices are late" message, a warning on the site, and one "up to date again" message.

```bash
sudo docker stop evehauler-refresh
```
