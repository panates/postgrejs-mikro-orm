# The single-use pool setting

MikroORM's Cloudflare Workers guide configures `driverOptions: { max: Infinity, maxUses: 1 }`, a
`pg-pool` option: a connection is closed when it is released rather than kept idle, so one request
never uses a connection another request opened.

PostgreJS's pool takes its options from lightning-pool, which had no such option, and an unknown key
was ignored without a word. MikroORM's own test (`postgresql-single-use-connections.test.ts`) saw 5
acquires where it expects 18 distinct connections. It was reported from here: lightning-pool
4.15.0 added `maxUses`, and postgrejs 3.16.0 forwards it (panates/postgrejs#118).

This package passes the option through unchanged. A unit test pins that it reaches the pool
configuration, and a live test shows three queries on three backends and `totalConnections` 0
afterwards. The peer floor stays `postgrejs >=3.15.0`: below 3.16 the option is ignored and nothing
else changes.
