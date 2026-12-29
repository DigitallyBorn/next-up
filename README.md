# Next Up

A small storefront built from your group's Steam wishlists. It keeps the multiplayer games,
ranks them by how many of you want each one, and prices the copies the group is still missing
on Steam and at third-party shops.

## Run it

    cp .env.example .env        # add STEAM_API_KEY, ideally ITAD_API_KEY too
    docker compose up -d --build

Then open http://127.0.0.1:8098 (the port is bound to localhost only) and paste everyone's Steam profile links.

Without Docker (Node 22+): `npm run check -- <your profile link>`, then `npm start`.
There are no npm dependencies to install.

In Docker the same API check is:

    docker compose exec next-up node check.js <your profile link>

`npm run demo` starts it with invented games and people, no keys needed.

## Groups

Make as many groups as you like and switch between them at the top of the page. Each has its own people
and proposals; someone can be in several. The address ends in the group's id, so a copied link opens that
group. Groups aren't private: anyone who can open the page can see and edit all of them.

## What each friend has to do

Steam > Profile > Edit Profile > Privacy Settings: set **My profile** and **Game details** to Public.
- Private wishlist: their wants can't be seen.
- Private library: ownership is unknown, so the app counts them as needing a copy and marks them "?".

## How prices are worked out

- Copies needed = the people switched on at the top who don't own the game.
- "Best" only considers Steam and offers that aren't tied to another launcher. GOG, Epic and similar
  offers are listed and labelled, but don't win, because the copies your friends own are on Steam.
- With CheapShark, activation isn't reported, so those offers say "check activation".
- Prices are cached for REFRESH_HOURS. The shop's own page is always the final word.

## Access

There is no login: anyone who can open the page can edit the group. Keep it on your LAN or Tailscale,
or put it behind a reverse proxy with authentication.

Data lives in one file, `state.json`, in the `/data` volume.

## Deploying

Push `main` to `/srv/git/next-up.git`. Its post-receive hook runs `deploy/update.sh`, which checks the
code out into `/srv/docker-stacks/next-up` and rebuilds the container. `.env` lives only in that folder.
