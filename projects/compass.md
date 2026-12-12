# Come Together Compass

**A community resource discovery platform that connects people with local food banks, shelters, healthcare clinics, and support services through an interactive map.**

* **Role:** Software Engineer (Senior Capstone Peer Contributor with Community Pay It Forward)

* **Stack:** Vue 3, TypeScript, Pinia, Leaflet, Node.js, Express, PostgreSQL, Prisma, Python

Finding local social services often requires digging through spreadsheets, PDFs, or disconnected agency websites. Built in partnership with Community Pay It Forward, Come Together Compass brings regional nonprofit and public assistance programs into a single web application so residents and caseworkers can locate help nearby.

![](assets/images/compass-map-preview.jpg)

The main interface opens to a Leaflet map centered on the user's region, built with Vue 3, TypeScript, and Pinia. Users can pan, zoom, and browse the sidebar directory with distance calculations to locate nearby assistance programs across color-coded categories.

![](assets/images/tags_menu.png)

Because people looking for aid usually need specific support right away, a filter panel lets users search by keyword and narrow down listings by category or tag, including options for telehealth, physical locations, housing assistance, and veteran or family services.

![](assets/images/Resource-Pin-Detail.png)

Selecting any pin opens a popup card containing operating hours, street addresses, Google Maps direction links, phone numbers, and service tags. These records are served through a Node.js and Express REST API with Zod validation and a normalized PostgreSQL database managed via Prisma.

![](assets/images/chatbot.png)

For users who are unsure where to start or need immediate guidance, Compass Chat offers a conversational interface with built-in 988 and 911 crisis helpline banners. Users can describe what they are going through in plain language to get supportive responses and connect with relevant local resources.

![](assets/images/data-ingestion-cli.png)

Behind the map is a Python ETL pipeline (`python -m etl --seed-db`) that ingests records from IRS 990, OpenStreetMap, and HUD datasets, filters them by target ZIP codes, geocodes coordinates via the Census REST API, and deduplicates entities into PostgreSQL, paired with automated Vitest suites to keep location data accurate.