# Putting SubHunt on buracao.com/subhunt

SubHunt shares the Lightsail server with Buracão and Battleship. Its setup follows theirs; the server itself
is described in `docs/AWS_SETUP.md` in the Buracao repository.

**You need** the `buracao` SSH entry and its key on the computer you run this from. On Windows, run these in Git Bash.

| Command | What it does |
| --- | --- |
| `bash scripts/setup-server.sh` | Prepares the server. Needed once, and safe to run again. |
| `bash scripts/deploy.sh` | Tests, copies and starts the committed code. A restart ends any match in progress. |

**On the server**

| Item | Value |
| --- | --- |
| Service | systemd `subhunt`, limited to 200 MB of memory (it uses about 90) |
| Code | `/opt/subhunt/app` |
| Address | `127.0.0.1:3020`; Buracão uses 3002 and Battleship 3010 |
| Web route | `/etc/caddy/buracao.com.d/subhunt.caddy` |
| Health check | `https://buracao.com/subhunt/healthz` |

Games live in memory. There is no database.

**To take it off:** `sudo systemctl disable --now subhunt`, remove the Caddy file above, then `sudo systemctl reload caddy`.
