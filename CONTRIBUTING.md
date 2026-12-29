# Contributing

## Keeping the Render free service awake

The API runs on Render's free tier, which spins down after about 15 minutes of
inactivity. A sleeping instance cannot wake itself, so keeping it warm requires
outside requests to the public health endpoint:

- `GET https://<your-service>.onrender.com/health`

The endpoint is public, rate-limit-free, and does not touch the database.

### Set the `RENDER_HEALTH_URL` repository variable

The manual GitHub Actions workflow (`.github/workflows/keep-alive.yml`) reads
the health URL from a repository variable, not from a hard-coded hostname.

1. Open the repository on GitHub.
2. Click **Settings**.
3. In the left sidebar, click **Secrets and variables**, then **Actions**.
4. Select the **Variables** tab.
5. Click **New repository variable**.
6. Set **Name** to `RENDER_HEALTH_URL`.
7. Set **Value** to your Render service URL followed by `/health`, for example
   `https://<your-service>.onrender.com/health`.
8. Click **Add variable**.

This is a public URL, not a secret. Do not store it under the **Secrets** tab.

To test the workflow after setting the variable:

1. Open the repository's **Actions** tab.
2. Select **Keep Backend Warm** in the left sidebar.
3. Click **Run workflow**, choose branch `main`, and click **Run workflow**.
4. Open the completed run and expand **Ping health endpoint**.
5. A successful run prints only the HTTP status and total time, for example:
   `HTTP 200 in 0.85s`.

> Scheduled runs are commented out in `.github/workflows/keep-alive.yml` while
> this repository is private, because scheduled Actions jobs consume private
> repository minutes. If the repository becomes public, uncomment the
> `schedule` block (`cron: '1-59/5 * * * *'`) and commit the change.

### Option A: UptimeRobot (free 5-minute HTTP monitor)

1. Sign in to UptimeRobot (or create a free account) at
   <https://uptimerobot.com/>.
2. From the dashboard, click **Add New Monitor**.
3. Choose **Monitor Type**: **HTTP(s)**.
4. Enter a **Friendly Name**, for example `GreenRoute API health`.
5. Enter the **URL**: `https://<your-service>.onrender.com/health`.
6. Set **Monitoring Interval** to **5 minutes** (available on the free plan).
7. Under **Alert Contacts**, select your email address so you are notified if
   the service goes down (add one under account alert-contact settings if the
   list is empty).
8. Leave the HTTP method as **GET** and save the monitor with **Create Monitor**.
9. Use **Test Notification** / **Test** if shown, then confirm the monitor
   status becomes **Up** with HTTP `200`.

### Option B: cron-job.org (alternative)

1. Sign in to cron-job.org (or create a free account) at
   <https://cron-job.org/>.
2. Open the dashboard and click **Create cronjob**.
3. Enter a **Title**, for example `GreenRoute API health`.
4. Enter the **Address**: `https://<your-service>.onrender.com/health`.
5. Under **Schedule**, choose **Every 5 minutes** (or use the custom schedule
   `*/5 * * * *`).
6. Leave the request method as **GET**.
7. Enable failure notifications / email alerts if you want downtime warnings.
8. Click **Create** (or **Save**).
9. Use **Test run** / **Execute now**, if available, and confirm the response
   status is `200`.

### Why two pingers are better

A single pinger is a single point of failure: if GitHub Actions is delayed or its schedule is disabled, Render can still spin down. Running an independent external monitor alongside it means either one can wake and keep the API warm, and the external monitor can also alert you when `/health` stops returning `200`.

### The 60-day rule for GitHub scheduled workflows

GitHub automatically disables scheduled workflows in a public repository after **60 days with no repository activity**, and emails a warning to the repository owner. To recover, open **Actions**, select the disabled workflow, and re-enable it — or rely on the external pinger so the service stays awake regardless.
