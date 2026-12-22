# Jallow's Fruits Business Management System

**Developed by OceanBrown Creative Studio**

This repository contains the production-ready Jallow's Fruits business management system. The project is prepared for private deployment and does not depend on platform-specific runtime plugins or external object-storage helpers.

## Production Setup

1. Install dependencies:

```bash
npm install
```

2. Create `.env` from `.env.example` and set strong production values:

```env
NODE_ENV=production
DATABASE_URL=postgres://USER:PASSWORD@HOST:5432/DB_NAME
SESSION_SECRET=change-this-to-a-long-random-secret
RECEIPT_SHARE_SECRET=change-this-to-another-long-random-secret
PUBLIC_APP_URL=https://your-domain.com
HOST=127.0.0.1
PORT=8081
```

3. Apply database schema:

```bash
npm run db:push
```

4. Build and start:

```bash
npm run build
npm start
```

## Development

```bash
npm install
npm run dev
```

Before every deployment, run:

```bash
npm run check
npm run build
```

## Ownership and Branding

- Product: Jallow's Fruits Business Management System
- Developer: OceanBrown Creative Studio
- Signature: Developed by OceanBrown Creative Studio for Jallow's Fruits

## Storage

Uploads are handled through local application storage under `/uploads` and served through `/objects/uploads/*`. Platform-specific object storage helpers and development-only Vite plugins have been removed.

## Security Notes

- Never commit `.env`.
- Use strong secrets for `SESSION_SECRET` and `RECEIPT_SHARE_SECRET`.
- Use HTTPS in production.
- Keep database backups.
- Keep owner/back-desk, admin, developer, and employee accounts separate.
- Run dependency audits before major releases.

## Roles

- Back Desk / Owner: full business control and sensitive system oversight.
- Admin: normal business administration, limited from Back Desk-only controls.
- Developer: safe UI/developer configuration access only.
- Employee: controlled by page permissions and action permissions.

## Deployment Checklist

- [ ] `.env` configured
- [ ] Database connection tested
- [ ] `npm run check` passes
- [ ] `npm run build` passes
- [ ] Upload directory exists and is writable
- [ ] HTTPS/domain configured
- [ ] Backups configured
- [ ] Admin and employee permissions tested

## Maintenance

Use Git branches for all changes, review diffs before merging, and keep releases tagged. Keep this project private unless you intentionally publish it.

## Security Dependency Audit Update

This build includes a production dependency cleanup pass for npm audit findings.

Changes made:
- Removed unused Uppy/Replit-era upload dependencies.
- Removed the vulnerable `xlsx` package and replaced report spreadsheet export with safe built-in Excel XML output.
- Upgraded Express, session, Vite, Drizzle ORM, Puppeteer, PostCSS, Tailwind CSS, WS, Rollup/esbuild-related packages, and other vulnerable transitive packages.
- Added npm overrides for vulnerable nested packages where the parent package has not yet updated its dependency range.
- Kept the project signature as **Developed by OceanBrown Creative Studio** while keeping the business branding as **Jallow's Fruits**.

Verification commands completed successfully:

```bash
npm audit
npm run check
npm run build
```

Audit result: `found 0 vulnerabilities`.
