# Changelog
<!-- rman:documented-up-to 504b109ace93fcea4974965c7f65af4f88ea3946 -->

## v1.1.0 (2026-11-29)

The first release. 1.0.0 was never published: its tag was not pushed, so the release workflow
bumped the version again.

### ✨ Features

- add a MikroORM 7 driver that runs on PostgreJS (63955e4)

### 📚 Documentation

- move the design decisions out of CLAUDE.md into docs/decisions (504b109)

### 🧪 Tests

- run MikroORM's own PostgreSQL suite against the driver (4c73602)
- cover MikroORM's single-use pool setting on postgrejs 3.16 (d07dfc5)

### 🧹 Chores

- set up the repository to the Panates standard (c733ce3)

### 💬 General Changes

- Initial commit (22ededf)
