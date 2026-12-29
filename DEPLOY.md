# Putting SubHunt on buracao.com/subhunt

SubHunt is one small Node program. It listens on a local port, and Caddy, which already
serves buracao.com, passes `/subhunt/` to it. Matches live in memory; there is no database.

**Needs:** Node 18 or newer, and port 8090 free (or choose another in both files below).

1. **Copy the project** to the server as `/opt/subhunt`, without `node_modules`. For example, from this folder:

   ```
   tar --exclude=node_modules --exclude=.git -czf subhunt.tgz .
   scp subhunt.tgz USER@SERVER:/tmp/
   ```

   Then on the server:

   ```
   sudo mkdir -p /opt/subhunt && sudo tar -xzf /tmp/subhunt.tgz -C /opt/subhunt
   cd /opt/subhunt && sudo npm ci --omit=dev
   ```

2. **Run it as a service:**

   ```
   sudo cp deploy/subhunt.service /etc/systemd/system/
   sudo systemctl daemon-reload && sudo systemctl enable --now subhunt
   curl http://127.0.0.1:8090/healthz
   ```

   The last line should answer `ok 0 rooms`.

3. **Add the route to Caddy.** Put the lines from `deploy/Caddyfile.snippet` inside the existing
   `buracao.com { ... }` block. If that block uses `handle` for the other games, keep this one beside them,
   above any catch-all `handle { ... }`. Then:

   ```
   sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
   ```

4. Open <https://buracao.com/subhunt/>.

**Updating:** copy the new files over, run `npm ci --omit=dev` if `package.json` changed, then
`sudo systemctl restart subhunt`. A restart ends any match in progress.

If the other games run in Docker instead, the same program works in a container: `node:22-alpine`, `npm ci --omit=dev`,
`CMD ["node", "server/index.js"]`, and point Caddy at that container's name and port 8090.
