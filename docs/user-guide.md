# MakeMyEntry — End-User Guide

Welcome to **MakeMyEntry**! MakeMyEntry makes it simple to discover live and online events, reserve general-admission passes, keep your QR passes in one digital wallet, and host your own events.

---

## 1. Getting Started (Your Account)

- **Create an account (`/register`)**: Sign up with your name, email address, and a password (at least 8 characters).
- **Verify your email (`/verify-email`)**: Check your inbox for the verification link. If you missed it, open **Profile** (`/profile` by clicking your name in the top bar) and click **Resend Verification**.
- **Sign in & Password Reset (`/login`, `/forgot-password`)**: Sign in anytime, or request a password-reset email if you forget your password.
- **Light & Dark Theme**: Use the sun/moon toggle in the top bar to switch between Light and Dark mode at any time.

---

## 2. For Attendees: Finding & Booking Events

### Step 1: Discover Events (`/`)
- Browse upcoming events on the home page.
- Filter by **All Events**, **In Person**, **Online**, or **Hybrid**, pick a date from the date strip, or search by event name, venue, or city.

### Step 2: Choose Your Ticket Tier (`/events/[eventId]`)
- Click any event to view its schedule, venue details, and **General-Admission Ticket Tiers** with live availability counts.
- **Private Events**: If an event is invite-only, enter the **Access Code** provided by the organizer to unlock it.
- Use the **+ / −** buttons to choose how many passes you want, then click **Buy Ticket**.

### Step 3: Complete Checkout (`/checkout/[bookingId]`)
- **Free Events**: Your booking is confirmed right away and your QR passes appear immediately in your **Ticket Wallet**.
- **Paid Events**: Your selected passes are held exclusively for you for **15 minutes** (shown by the live countdown timer). Click **Pay** to complete payment via Razorpay. Once payment is verified, your booking is confirmed automatically.
- Track all past and pending orders anytime under **Bookings** (`/bookings`).

### Step 4: Use Your Ticket Wallet (`/tickets`)
- Open **Tickets** to see all your confirmed passes.
- Each pass shows the event time, venue, booking reference, tier, pass status (**Valid** or **Used**), and a scannable **QR code**.
- Click **Download PDF** below any pass to save or print a clean copy for offline access at the gate.

---

## 3. For Event Organizers: Hosting & Managing Events

### Step 1: Create Your Organization (`/dashboard`)
- Open **Organizer** (`/dashboard`) and click **New Organization**.
- Newly created organizations start as **Pending** until approved by a platform administrator. Once **Approved**, you can publish events publicly or privately.

### Step 2: Add a Venue & Build Your Event
- **Venues tab**: Add your venue name, city, and address (required before publishing an in-person or hybrid event).
- **Events tab**:
  1. Enter your event title, URL slug, format (`In Person`, `Online`, or `Hybrid`), visibility (`Public Discovery` or `Private (Access Code)`), and optional cover image URL.
  2. Pick **Starts At** and **Ends At** using the calendar and time picker.
  3. Click **Create Draft**.
  4. Click **Tiers** on your draft to add free or paid general-admission ticket tiers (name, price in INR, and total quantity).
  5. Click **Publish** when you are ready for attendees to book. (You can also **Cancel** a published event from the same card if needed.)

### Step 3: Invite Your Team (`/invitations/accept`)
- In the **Team** tab of **Organizer Studio**, invite teammates by email as **Staff (Gate Check-in)**, **Event Manager**, or **Admin**.
- Teammates open the invitation link (`/invitations/accept`), sign in, and click **Accept Invitation** to join your workspace.
- Owners/Admins can update member roles or remove members from the **Team** tab.

---

## 4. For Gate Staff: Venue Check-In

- Open **Organizer Studio** (`/dashboard`) and click **Check-In** on the event card (`/dashboard/events/[eventId]/check-in`).
- At the top of the screen, monitor live **Total Issued**, **Checked In**, and **Remaining** pass counts.
- **Check in attendees** in either of two ways:
  1. Scan or paste the attendee's QR token (`mme_tkt_...`) or Pass Code (`MME-TKT-...`) and click **Check In**.
  2. Search by attendee name, email, booking reference, or pass code in the lookup list and tap **Check In**.
- Every pass is **single-use** — if someone tries to scan the same pass twice, the gate screen immediately flags that it has already been checked in.

---

## 5. Quick FAQ

- **What happens if my 15-minute checkout timer runs out?**
  Your reserved passes are automatically released so other attendees can book them. Just return to the event page and start a new booking.
- **Why can't I publish my event yet?**
  Make sure your organization status is **Approved** and, for in-person or hybrid events, that you selected a **Venue** when creating the event.
- **Can I share my QR pass screenshot?**
  Treat your QR pass like cash — each pass works for **one entry only**, so keep it private until you arrive at the gate.
