# HazriKhata: build spec

Build an offline Android app for a shop owner to track worker attendance, salary and advances. It replaces a paper diary. The user is not technical, so every daily action must take one or two taps.

## Stack
- React + TypeScript + Vite, wrapped with Capacitor for Android
- SQLite (`@capacitor-community/sqlite`) for storage. Do not use localStorage for records
- No server and no login. Everything works offline

## Data model
- Store: id, name
- Worker: id, storeId, name, joinDate, leftDate (optional)
- Salary: workerId, monthlyAmount, effectiveFrom (month)
- Attendance: workerId, date, status (full | half | absent | holiday). One row per worker per date
- Transaction: id, workerId, date, type (advance | salary_paid), amount, note
- EditLog: record type, record id, old value, new value, changedAt

## Money rules
- Daily rate = monthly salary / actual days in that month (28 to 31)
- full = 1 day, half = 0.5, absent = 0, holiday = 1
- The shop opens all 7 days. There is no weekly off
- Earned for a month = salary × paid units / days in month. Round only this result, so a full month equals the salary exactly
- Store money as integer paise
- An unmarked day earns nothing and is shown as "Not marked", never silently treated as present
- Balance = all earned − all advances − all salary paid, across all months, so it carries forward by itself
- Balance >= 0: show in green as "Can take ₹X"
- Balance < 0: show in red as "Extra taken ₹X"

Example: ₹6000 in a 30-day month, 5 full days, ₹500 taken. Earned ₹1000, can take ₹500 (green).

## Screens
1. Stores: list, add, rename, delete
2. Store home:
   - Date picker on top, today by default
   - "Today is holiday" button (label shows the chosen date if it is not today), with confirmation and undo. Marks every worker who had joined by that date
   - Worker rows: name, attendance status for the date, green or red amount on the right
   - Add worker, and a count of workers
3. Worker sheet for the chosen date: Absent / Half day / Full day, "Money taken" (amount + optional note), "Salary paid"
4. Worker history: month calendar with attendance colours, then a PhonePe-style transaction list (date, amount, note, newest first), and month totals

## Safety
- If an advance is more than the available balance, warn: "This is ₹X more than earned. Give anyway?" The owner decides; never block
- Every attendance entry and transaction can be edited or deleted. Keep the old value in EditLog and show it in history
- Removing a worker archives them (leftDate) and keeps their history. Deleting a store asks the user to type its name
- A salary change applies from a chosen month and does not alter earlier months

## Backup
- "Back up now": export all data as one JSON file and open the Android share sheet (Google Drive, WhatsApp)
- "Restore": pick a backup file, show its date, confirm before replacing data
- Show a reminder if the last backup is more than 7 days old

## UI
- Mobile first, large touch targets (48dp minimum), large readable numbers
- Glassmorphism: soft gradient background with frosted cards. Use backdrop blur only on the header and bottom sheets so cheap phones stay smooth
- Text must stay high contrast. Status is shown with words or icons as well as colour

## Build order
1. Money calculation functions with unit tests (30, 31, 28 and 29 day months, half days, holiday, carry-forward, salary change)
2. Database and backup/restore
3. Screens
4. Capacitor Android build and README with steps to make a signed APK

## Required tests (all must pass before building any screen)
Each worker has their own salary and salary history. Never use a shared or default salary.

| # | Monthly salary | Case | Money taken | Expected earned | Expected balance |
|---|---|---|---|---|---|
| 1 | ₹6000 | 30-day month, 5 full days | ₹500 | ₹1000.00 | +₹500.00 |
| 2 | ₹9000 | 31-day month, 10 full + 1 half | 0 | ₹3048.39 | +₹3048.39 |
| 3 | ₹7500 | 30-day month, 10 full, 2 half, 1 holiday, 3 absent | ₹3500 | ₹3000.00 | -₹500.00 |
| 4 | ₹6000 | 31-day month, all full | 0 | ₹6000.00 | +₹6000.00 |
| 5 | ₹6000 | February 2027, all 28 days full | 0 | ₹6000.00 | +₹6000.00 |
| 6 | ₹6000 | February 2028, all 29 days full | 0 | ₹6000.00 | +₹6000.00 |

- Carry forward: after case 3, earning ₹2000 next month gives a balance of +₹1500.00
- Salary change: ₹6000 for all of January 2027, then ₹7000 for all of February 2027, earns ₹13000.00 in total
- Two workers with different salaries marked on the same day must get different amounts
- Marking a date again replaces the old status; it never counts twice
- Undoing a holiday restores each worker's earlier status
- Double-tapping Save must create only one transaction
- Editing or deleting an entry updates the balance immediately

## Look and feel
- Should feel like a shop ledger made by a person, not a generic template
- One soft background gradient in warm tones, one accent colour (deep saffron). Green and red are only for balances
- No purple-blue neon gradients, emoji icons, sparkle icons, marketing slogans or decorative charts
- One icon set and one typeface that shows ₹ and Hindi clearly, bundled in the app so it works offline
- Plain words on buttons: "Holiday", "Money taken", "Salary paid", "Back up now"
- Indian number format (₹1,00,000) and dates like "23 Dec, Wed"
- Short, subtle animations only. Show a clear confirmation after every save

## Holiday button (must have)
- A large, always visible button on the store home, above the worker list: "Today is holiday" (or "Mark 20 Dec as holiday")
- One tap, then confirm. All workers get full pay. Show "Holiday" on each row and an "Undo holiday" button

## Creator credit
- No login screen. On opening, show "HazriKhata" with a small line below: "Made by Adhyatm Mudgal"
- Fade it in, total under 1.5 seconds, never delaying the app further
- Repeat the same small line at the bottom of Settings. Nowhere else

## Colours (light theme only)
- Background gradient #FFF7ED to #FDE8D0; cards white at 75% opacity
- Text #2B211A, secondary text #6B5D52
- Main buttons #B45309 with white text
- Can take money #15803D, extra taken #B91C1C, holiday #1D4ED8
- Attendance marks: filled circle (full), half-filled (half), empty (absent), always with a word

## Logo files (in assets/logo)
- icon-foreground.png: remove the white background, place on solid #B45309 as the Android adaptive icon
- icon-mono.png: make white transparent, use as the themed icon
- icon-full.png: fallback icon
- logo-horizontal.png: opening screen, above the creator credit

## Opening animation
- CSS and SVG only. No video and no animation library
- Cream #FFF7ED background. Mark fades in and scales 90% to 100%, then the name and credit appear
- Trace the mark as SVG so the tick can draw itself. If the trace does not match the logo, only fade the PNG
- Under 1.5 seconds, fresh launch only, tap to skip, respect reduced motion
- Native splash uses the same background so there is no flash

## Final build order (replaces the earlier one)
1. Money functions and all Required tests
2. Database, backup and restore
3. Screens, including the holiday button
4. Logo and icons
5. Opening animation and creator credit
6. Signed release APK. Keep the keystore and passwords out of Git. Write a README with the build and update steps
