import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core'

export const guests = pgTable('guests', {
  id: serial('id').primaryKey(),
  eventId: integer('event_id').notNull(),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  group: text('group'),
  invitedAt: timestamp('invited_at'),
})

export const rsvps = pgTable('rsvps', {
  id: serial('id').primaryKey(),
  guestId: integer('guest_id').notNull(),
  status: text('status').notNull(),
})

export const tokens = pgTable('tokens', {
  id: serial('id').primaryKey(),
  guestId: integer('guest_id').notNull(),
  token: text('token').notNull(),
})

const SCHEMA = `
  create table guests (id serial primary key, event_id int not null, first_name text not null,
    last_name text not null, "group" text, invited_at timestamp);
  create table rsvps (id serial primary key, guest_id int not null, status text not null);
  create table tokens (id serial primary key, guest_id int not null, token text not null);
`

export const NAMES = [
  ['Anna', 'Peeters', 'Family'],
  ['Bram', 'Janssens', 'Friends'],
  ['Clara', 'Maes', 'Family'],
  ['Dries', 'Jacobs', null],
  ['Eva', 'Mertens', 'Friends'],
  ['Femke', 'Willems', 'Work'],
  ['Gert', 'Claes', 'Work'],
  ['Hanne', 'Goossens', null],
  ['Ilse', 'Wouters', 'Family'],
  ['Jonas', 'De Smet', 'Friends'],
  ['Kato', '100% Vlaams', 'Work'],
  ['Lars', 'Dubois', null],
] as const

export async function createDb() {
  const pg = new PGlite()
  await pg.exec(SCHEMA)
  const db = drizzle(pg)

  await db.insert(guests).values(
    NAMES.map(([firstName, lastName, group], i) => ({
      eventId: i < 11 ? 1 : 2,
      firstName,
      lastName,
      group,
      invitedAt: i % 3 === 0 ? null : new Date(Date.UTC(2026, 5, i + 1)),
    })),
  )
  await db.insert(rsvps).values([
    { guestId: 1, status: 'yes' },
    { guestId: 2, status: 'no' },
    { guestId: 5, status: 'yes' },
  ])
  await db.insert(tokens).values([
    { guestId: 1, token: 'a1' },
    { guestId: 1, token: 'a2' },
    { guestId: 3, token: 'c1' },
  ])

  return db
}

export type Db = Awaited<ReturnType<typeof createDb>>
