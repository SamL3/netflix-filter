# Netflix Filter

A small personal site for finding something to watch on Netflix. Filter by language, genre, score, type and film industry, search by word or topic, and hide what you have already started.

![Netflix Filter search page](docs/screenshot.png)

## Features

- **Filters:** movies or series, original language, film industry (Bollywood, Korean, anime and more), minimum score, and sort order
- **Genres:** include some, exclude others, and match any or all
- **Word search:** matches titles and TMDB topics, so "heist" also finds heist movies without the word in their name
- **Leaving soon (optional):** shows titles that leave Netflix in the next 31 days, soonest first
- **Saved searches:** save, update and delete, shared across your devices
- **Hidden list:** hide titles you never want to see, and take them off the list again
- **Profiles:** each has its own watch history, watched marks and hidden list, and each browser remembers its profile
- **No accounts:** one access key, entered once per browser
- **Edge extension (optional):** copies your Netflix watch history into the site

## How it works

| Folder | What it is |
| --- | --- |
| `web/` | The page: one HTML file with no build step or dependencies |
| `api/` | Two Azure Functions, also without dependencies. `discover` calls TMDB and `state` saves your data |
| `netflix-filter-sync/` | The browser extension (Manifest V3) |
| `setup.ps1` | Creates the storage account, saves the settings and deploys |

The site runs on Azure Static Web Apps. Your TMDB key and access key are app settings in Azure, never in the page. Searches, profiles and history are kept in one private file in Azure Blob Storage.

## Set it up

You need:

- An Azure subscription and the [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli)
- [Node.js](https://nodejs.org), for the deployment tool
- A free [TMDB](https://www.themoviedb.org) API key
- PowerShell
- Optional: a free [Streaming Availability API](https://developers.movieofthenight.com) key, for the Leaving soon filter

**1. Create the Static Web App**

```powershell
az login
az group create -n rg-nfs -l westus2
az staticwebapp create -n nfs-filter -g rg-nfs -l westus2 --sku Free
```

**2. Deploy**

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1
```

It asks for your TMDB key and the optional Leaving soon key, deploys the site and prints your access key. Keep the access key in a password manager.

Run the same command again to deploy changes. Your keys and data are kept.

| Option | What it does |
| --- | --- |
| `-App`, `-Group` | Use different Azure names |
| `-StorageLocation` | Region for the storage account (default `westus3`) |
| `-NewAccessKey` | Replace the access key. Every browser asks for the new one |
| `-NewTmdbKey` | Replace the TMDB key |
| `-NewLeavingKey` | Add or replace the Leaving soon key |

**3. Use your own domain (optional)**

Add a CNAME record that points to the app's `azurestaticapps.net` address, then:

```powershell
az staticwebapp hostname set -n nfs-filter -g rg-nfs --hostname your.domain.com
```

## Watch history

**Only not started** hides what is in your Netflix history. There are two ways to load it:

- **CSV file:** on Netflix, open Account, your profile, Viewing activity, then **Download all**. Load the file under **Setup** in the site's footer.
- **Extension:** syncs one Netflix profile per browser. It checks for new history when you open the site, if the last sync was more than 12 hours ago.

### Install the extension

1. Change `nfs.saml3.com` to your own address in `netflix-filter-sync/manifest.json` (two places) and `netflix-filter-sync/background.js` (one place).
2. Open `edge://extensions` or `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the `netflix-filter-sync` folder.
4. Sign in to Netflix, open your site and click **Connect Netflix**.

The extension opens your watch history in a background tab, presses **Show More** until it has read what is new, and closes the tab. It never touches the buttons that hide or clear history.

## Privacy and security

- Anyone with the access key can see and change everything on the site. Treat it like a password.
- Your watch history is stored in your own Azure account.
- Never commit keys or history files. `.gitignore` covers the usual ones.

## Limits

- Titles are matched to your history by name, so a few can slip through or be hidden by mistake.
- Language means the original language, not dubs or subtitles.
- TMDB has no Horror, Romance or Thriller genre for series.
- Netflix history cannot show whether you finished a title, only that you started it.
- Leaving dates come from a third party, so some can be missing or have no exact date. The list is fetched at most once a day.
- The extension depends on Netflix's page layout and may break if Netflix changes it.

## Credits and disclaimer

This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming availability data is by JustWatch. Leaving dates are by the Streaming Availability API from Movie of the Night.

This is an independent personal project. It is not affiliated with, endorsed by or sponsored by Netflix. Netflix is a trademark of Netflix, Inc.

## License

[MIT](LICENSE)
