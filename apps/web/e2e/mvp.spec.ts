import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';

const dbUrl = process.env.DATABASE_URL;
const sql = dbUrl
  ? postgres(dbUrl, {
      ssl: dbUrl.includes('localhost') ? false : 'require',
    })
  : null;

test.describe('MakeMyEntry Full-Stack E2E (Backend + Frontend)', () => {
  const suffix = randomUUID().slice(0, 8);
  const email = `pw-e2e-${suffix}@example.com`;
  const password = 'StrongPassword!123';
  const orgName = `PW Studio ${suffix}`;
  const orgSlug = `pw-studio-${suffix}`;
  const eventTitle = `PW Live Summit ${suffix}`;
  const eventSlug = `pw-live-${suffix}`;

  test.afterAll(async () => {
    if (!sql) return;
    try {
      const [user] = await sql<{ id: string }[]>`
        SELECT id FROM users WHERE email = ${email}
      `;
      const [org] = await sql<{ id: string }[]>`
        SELECT id FROM organizers WHERE slug = ${orgSlug}
      `;
      const [ev] = await sql<{ id: string }[]>`
        SELECT id FROM events WHERE slug = ${eventSlug}
      `;

      if (ev) {
        await sql`DELETE FROM check_ins WHERE event_id = ${ev.id}`;
        await sql`DELETE FROM tickets WHERE event_id = ${ev.id}`;
        await sql`DELETE FROM booking_items WHERE booking_id IN (SELECT id FROM bookings WHERE event_id = ${ev.id})`;
        await sql`DELETE FROM payments WHERE booking_id IN (SELECT id FROM bookings WHERE event_id = ${ev.id})`;
        await sql`DELETE FROM bookings WHERE event_id = ${ev.id}`;
        await sql`DELETE FROM ticket_types WHERE event_id = ${ev.id}`;
        await sql`DELETE FROM events WHERE id = ${ev.id}`;
      }
      if (org) {
        await sql`DELETE FROM venues WHERE organizer_id = ${org.id}`;
        await sql`DELETE FROM organizer_members WHERE organizer_id = ${org.id}`;
        await sql`DELETE FROM organizers WHERE id = ${org.id}`;
      }
      if (user) {
        await sql`DELETE FROM platform_admins WHERE user_id = ${user.id}`;
        await sql`DELETE FROM refresh_sessions WHERE user_id = ${user.id}`;
        await sql`DELETE FROM auth_tokens WHERE user_id = ${user.id}`;
        await sql`DELETE FROM users WHERE id = ${user.id}`;
      }
    } finally {
      await sql.end();
    }
  });

  test('covers discovery, theme toggle, registration, profile, org/admin approval, DateTimePicker, booking, Ticket Wallet, and check-in', async ({
    page,
  }) => {
    test.skip(!sql, 'DATABASE_URL is required for full-stack Playwright E2E');

    // 1. Discovery & Light/Dark Theme Toggle
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Book Tickets' })).toBeVisible();

    await page.getByRole('button', { name: 'Switch to dark theme' }).first().click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.getByRole('button', { name: 'Switch to light theme' }).first().click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);

    // 2. Register & Update Profile
    await page.goto('/register');
    await page.getByPlaceholder('Aarav Sharma').fill('Playwright User');
    await page.getByPlaceholder('you@example.com').fill(email);
    await page.getByPlaceholder('Minimum 8 characters').fill(password);
    await page.getByRole('button', { name: 'Create Account' }).click();
    await page.waitForURL('/');

    await page.goto('/profile');
    await expect(page.getByText(email)).toBeVisible();
    await page.locator('input[type="text"]').fill('Playwright Updated');
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByText('Profile updated.')).toBeVisible();

    // 3. Organizer Studio: Create Org -> Admin Approve -> Venue -> Event with DateTimePicker -> Tier -> Publish
    await page.goto('/dashboard');
    await page.getByRole('button', { name: 'Create Organization' }).click();
    await page.getByPlaceholder('Indie Live Collective').fill(orgName);
    await page.getByPlaceholder('indie-live').fill(orgSlug);
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page.getByText('pending', { exact: true })).toBeVisible();

    // Grant platform admin to current user in DB and approve via /admin UI
    const [userRow] = await sql!`SELECT id FROM users WHERE email = ${email}`;
    await sql!`INSERT INTO platform_admins (user_id) VALUES (${userRow!.id}) ON CONFLICT DO NOTHING`;

    await page.goto('/admin');
    await expect(page.getByText(orgName)).toBeVisible();
    const orgCard = page.locator('div.bg-surface', { hasText: orgName }).first();
    await orgCard.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByText(orgName)).toBeHidden();

    // Return to Organizer Studio, add venue, create event using custom DateTimePicker
    await page.goto('/dashboard');
    await page.getByRole('button', { name: 'Venues' }).click();
    await page.getByPlaceholder('Venue name').fill('Main Auditorium');
    await page.getByPlaceholder('City').fill('Bengaluru');
    await page.getByPlaceholder('Address').fill('100 Church Street');
    await page.getByRole('button', { name: 'Save Venue' }).click();
    await expect(page.getByText('Venue added.')).toBeVisible();

    await page.getByRole('button', { name: 'Events' }).click();
    await page.getByPlaceholder('Event title').fill(eventTitle);
    await page.getByPlaceholder('event-slug').fill(eventSlug);
    await page.locator('select').nth(2).selectOption({ index: 1 });

    // Custom DateTimePicker for Starts At & Ends At
    await page.getByRole('button', { name: 'Select date & time' }).first().click();
    await page.getByRole('button', { name: 'Tomorrow · 6 PM' }).click();
    await page.getByRole('button', { name: 'Done' }).click();

    await page.getByRole('button', { name: 'Select date & time' }).first().click();
    await page.getByRole('button', { name: '+3 hrs' }).click();
    await page.getByRole('button', { name: 'Done' }).click();

    await page.getByRole('button', { name: 'Create Draft' }).click();
    await expect(page.getByText(eventTitle)).toBeVisible();

    // Add Free Tier & Publish
    await page.getByRole('button', { name: 'Tiers' }).first().click();
    await page.getByPlaceholder('Tier name').fill('Free Entry');
    await page.getByPlaceholder('Price (INR)').fill('0');
    await page.getByPlaceholder('Quantity').fill('20');
    await page.getByRole('button', { name: 'Add Tier' }).click();
    await expect(page.getByText('Ticket tier added.')).toBeVisible();

    await page.getByRole('button', { name: 'Publish' }).first().click();
    await expect(page.getByText('Event published!')).toBeVisible();

    // 4. Discovery -> Event Detail -> Book Free Pass -> Ticket Wallet (EventTicketPass)
    await page.goto('/');
    await page.getByPlaceholder('Search events, venues, or cities...').fill(eventTitle);
    await page.getByText(eventTitle).first().click();

    await expect(page.getByRole('heading', { name: eventTitle })).toBeVisible();
    await page.locator('button').filter({ has: page.locator('svg.lucide-plus') }).first().click();
    await page.getByRole('button', { name: 'Buy Ticket' }).click();
    await page.waitForURL('/tickets');
    await expect(page.getByRole('heading', { name: 'Upcoming Events' })).toBeVisible();
    await expect(page.getByRole('heading', { name: eventTitle }).first()).toBeVisible();
    await expect(page.getByText('Free Entry').first()).toBeVisible();
    await expect(page.locator('svg').filter({ has: page.locator('path') }).first()).toBeVisible();

    const passCodeText = await page.locator('[data-ticket-code]').first().getAttribute('data-ticket-code');
    expect(passCodeText).toMatch(/^MME-TKT-/);

    // 5. Gate Check-In: First scan succeeds, duplicate scan rejected
    await page.goto('/dashboard');
    await page.getByRole('link', { name: 'Check-In' }).first().click();
    await page.getByPlaceholder(/Paste QR token/).fill(passCodeText!.trim());
    await page.getByRole('button', { name: 'Check In' }).first().click();
    await expect(page.getByText(/Checked in Playwright Updated/)).toBeVisible();

    await page.getByPlaceholder(/Paste QR token/).fill(passCodeText!.trim());
    await page.getByRole('button', { name: 'Check In' }).first().click();
    await expect(page.getByText(/already been checked in/i)).toBeVisible();
  });
});
