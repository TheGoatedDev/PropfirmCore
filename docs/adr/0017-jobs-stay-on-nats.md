# Background jobs stay on NATS JetStream

The default stack runs background jobs on pg-boss, a queue inside Postgres. This repo already settles ingest through NATS JetStream (ADR 0002), with a worker that acks after commit.

Jobs stay on JetStream. The ingest route publishes `ingest.snapshot` and `ingest.fills`; the worker consumes them, one awilix scope and one wide event per message (`job <subject>`), linked to the request that published it through NATS headers. New background work goes on a JetStream subject the same way.

Moving to pg-boss would put the ingest flood, the hottest write path, into the same Postgres that settles the book, and would mean two queues while the move ran. JetStream already gives durable consumers, redelivery and back-pressure here.

Rejected: pg-boss for new jobs beside NATS for ingest (two queue systems to run and observe), and moving ingest onto pg-boss.
