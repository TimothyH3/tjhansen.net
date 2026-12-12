# Starlink Residential Price Map

**An interactive regional pricing map built to compare monthly Starlink service rates, regional discounts, and congestion fees while planning full-time travel.**

* **Role:** Creator and Software Engineer

* **Stack:** Leaflet, Uber H3, Supabase (PostgreSQL / PostGIS), Cloudflare Workers

Checking Starlink availability and monthly pricing across multiple destinations normally requires typing in individual street addresses one by one. This map visualizes regional pricing tiers on a single map so full-time travelers and remote workers can plan internet costs before deciding where to head next.

![](assets/images/map-hexes.jpeg)

The main view renders color-coded Uber H3 hexagonal cells over a Leaflet map, complete with a service tier legend and quick-jump buttons for major regions. Users can compare discounted zones (\$27.50 to $55/mo), standard rates ($120/mo), and congested high-demand areas ($130 to $170+/mo) across wide territories without guessing individual addresses.

![](assets/images/location-search.png)

Typing a city or ZIP code into the search bar surfaces matching destinations with coordinates and jumps directly to that location on the map.

![](assets/images/cell-details.png)

Clicking any hex cell opens the Selection Inspector sidebar with the base monthly rate, regional adjustments, one-time congestion surcharges, and the last verification timestamp. To keep lookups fast while keeping external traffic gentle, the backend stores pricing zones in Supabase with PostGIS using a 25 km spatial caching radius, refreshed gradually through scheduled Cloudflare Workers.