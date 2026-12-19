<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/pinfield-logo-on-dark.svg">
    <img src="assets/brand/pinfield-logo.svg" alt="Pinfield" width="280">
  </picture>
</p>

<p align="center"><b>See where your clients rank on every street.</b><br>Local rank grids for agencies: scan Google Maps results from a grid of points around a business, and send clients a report they understand. Self-hosted, with your own search key.</p>

<p align="center">
  <a href="https://amancollective.github.io/pinfield/example-report.html"><b>See an example report</b></a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#host-your-own">Host your own</a> ·
  <a href="#what-it-costs-to-run">What it costs to run</a>
</p>

![Three rank grids for a made-up dentist: each circle is a point around the business, coloured and numbered by where it ranked for one keyword](docs/example.png)

## What it does

Local rankings change block by block. A business can be first in the Google Maps results outside its door and invisible a kilometre away, where half its customers live. A single rank check from the office tells you almost nothing.

Pinfield runs the same search from a grid of points around the business and shows where it came at each one.

- **Rank grids** from 3 × 3 to 13 × 13 points, reaching as far as you choose, for up to 10 keywords per client.
- **Client reports** at a private link, with no sign-in: a map of every point, the average rank, how many points are in the top 3, the change since the last scan, and the businesses that beat them most often. Your agency's name goes at the top.
- **Weekly or monthly scans** that run on their own.
- **Exact matching** by Google's place ID, so a business that changes its name on Google keeps its history.
- **Your server, your key.** No per-client or per-location fee: you pay only for the searches you run.
- **A demo mode** with made-up businesses, so you can try everything before adding a key.

## How it works

1. Open the admin screens and press **Add a client**. Type the business name and town and press **Find**, then pick the right business. This fills in its location and Google place ID.
2. Add keywords, one per line, like `dentist near me`. Choose a grid size, how far it reaches from the business, and whether to scan every week, every month or only when you press **Scan now**. Pinfield shows how many searches each scan makes before you save.
3. Press **Scan now**. From each point, Pinfield asks [SerpApi](https://serpapi.com) for the Google Maps results a customer standing there would see, and notes where the business comes in the list.
4. Press **Copy report link** and send it to your client. The link always shows the latest scan, and anyone with it can open the report, so share it only with the client.

A point shows **20+** when the business wasn't in the first 20 results there. Averages count those points as 21, the way most rank grid tools do.

## What it costs to run

Pinfield is free. Each point and keyword is one search on your SerpApi plan:

| Grid | Points | Searches per keyword per scan |
| --- | --- | --- |
| 5 × 5 | 25 | 25 |
| 7 × 7 | 49 | 49 |
| 9 × 9 | 81 | 81 |
| 13 × 13 | 169 | 169 |

So a 7 × 7 grid with 3 keywords, scanned weekly, uses about 640 searches a month. Check [SerpApi's pricing](https://serpapi.com/pricing) for what that costs on your plan. Pinfield asks you to confirm before every scan you start by hand.

Reports show map tiles from [OpenStreetMap](https://www.openstreetmap.org/copyright) by default, with its credit on each map. That suits a small agency; if you send a lot of reports, set `PINFIELD_TILES` to a tile service you pay for, or to `none`.

## Host your own

Pinfield is a small Node.js server with no database and no dependencies. Clients and scans are JSON files in one folder, so backing up is copying that folder.

Whichever way you host it, set `PINFIELD_ADMIN_PASSWORD`. Without it, the admin screens only work on the computer Pinfield runs on. Your browser asks for the password the first time; any user name works.

### Render, in a few clicks

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/amancollective/pinfield)

1. Press the button, sign in to Render and press **Apply**. Render makes a random admin password for you.
2. Open your service, go to **Environment** and copy `PINFIELD_ADMIN_PASSWORD`.
3. On the same page, add `SERPAPI_KEY` (from your [SerpApi dashboard](https://serpapi.com/manage-api-key)) and `PINFIELD_AGENCY` (your agency's name), then save. Until you add the key, Pinfield runs in demo mode.
4. Open your service's address. You'll land on the admin screens.

The blueprint uses one of Render's paid plans with a small disk, because clients and scans need somewhere to live: on the free plan they'd be lost every time the service restarts. Check Render's pricing for the current cost.

### Docker

```bash
docker build -t pinfield https://github.com/amancollective/pinfield.git
docker run -p 8080:8080 -v pinfield-data:/data \
  -e PINFIELD_ADMIN_PASSWORD=pick-a-long-password \
  -e SERPAPI_KEY=your-serpapi-key \
  -e PINFIELD_AGENCY="Your Agency" \
  pinfield
```

The `-v` part keeps clients and scans in a Docker volume, so they survive updates. Put Pinfield behind HTTPS (most hosts and proxies do this for you) so the password isn't sent in the open, and set `PINFIELD_TRUST_PROXY=1` when it sits behind a proxy.

### On your own computer

You need [Node.js](https://nodejs.org) 22 or newer. There's nothing to install.

```bash
git clone https://github.com/amancollective/pinfield.git
cd pinfield
npm start
```

Open http://localhost:8080. Without `SERPAPI_KEY` you're in demo mode: try adding a client called **Maple & Main Dental**. To use a real key, run `SERPAPI_KEY=your-key npm start`.

Weekly and monthly scans run while the server is running, so a laptop that's asleep won't scan. Scans that were due catch up when it starts again.

## Settings

Set these as environment variables.

| Variable | What it does |
| --- | --- |
| `PINFIELD_ADMIN_PASSWORD` | The password for the admin screens. Needed to use them from any other computer. |
| `SERPAPI_KEY` | Your SerpApi key. Without it, Pinfield uses made-up demo data. |
| `PINFIELD_AGENCY` | Your agency's name, shown at the top of every report. |
| `PINFIELD_DATA_DIR` | Where clients and scans are kept. The default is a `data` folder next to Pinfield; Docker uses `/data`. |
| `PINFIELD_TILES` | Map tiles for reports: `osm` (the default), `none`, or your own tile address like `https://tiles.example.com/{z}/{x}/{y}.png`. |
| `PINFIELD_TILES_ATTRIBUTION` | The credit to show with your own tiles, as their terms ask. |
| `PINFIELD_SCHEDULE` | Set to `0` to stop weekly and monthly scans, for example on a test copy. |
| `PINFIELD_SCAN_CONCURRENCY` | How many searches run at once. The default is `4`. |
| `PINFIELD_TRUST_PROXY` | Set to `1` behind a proxy such as Render's. |
| `PORT` | The port to listen on. The default is `8080`. |

## Questions

**How accurate is it?** Each point is a real Google Maps search from that spot, through SerpApi, at the zoom you set (14 by default). It's what someone there would see at that moment. Results move during the day and differ a little by device, so compare trends over several scans rather than single numbers.

**Can I use another provider instead of SerpApi?** Not yet out of the box. Providers live in `src/providers.js` and need two functions, `search` and `find`; a pull request adding another is welcome.

**Can clients see each other's reports?** Each report link is long and random and shows one client only. Anyone who has a link can open it, so treat it like a shared document link. Delete and re-add a client to change its link.

**Is Pinfield affiliated with Google or SerpApi?** No. Google Maps is a trademark of Google LLC.

**Is it free?** Yes, with no paid version of this code. Hosting and searches cost what your providers charge.

## Want help?

Pinfield is made by **Aman Dudeja**. If you'd like it set up for your agency, or local SEO reporting built for your team, get in touch at **[amandudeja.com](https://amandudeja.com)**.

## Licence

Pinfield is released under the [GNU Affero General Public Licence, version 3](LICENSE). You can use it, change it and run it for your agency and your clients. If you offer a changed version as a service to other people, you need to share your changes under the same licence. That keeps improvements to a hosted rank tracker open for everyone.

The fonts are under the SIL Open Font Licence (see [site/fonts](site/fonts/README.md)). Map tiles are © OpenStreetMap contributors unless you set your own. The example report's businesses and rankings are made up. The Pinfield name and logo identify this project; see [docs/brand.md](docs/brand.md) for how to use them.

## Contributing

Bug reports, ideas and fixes are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).
