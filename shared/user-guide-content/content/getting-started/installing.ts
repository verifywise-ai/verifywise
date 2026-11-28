import type { ArticleContent } from '../../contentTypes';

export const installingContent: ArticleContent = {
  blocks: [
    {
      type: 'time-estimate',
      text: '**Setup time:** 20-30 minutes',
    },
    {
      type: 'heading',
      id: 'before-you-begin',
      level: 2,
      text: 'Prerequisites',
    },
    {
      type: 'paragraph',
      text: "VerifyWise runs on your infrastructure. Before you start, make sure you have these in place:",
    },
    {
      type: 'requirements',
      items: [
        {
          icon: 'Server',
          title: 'Server',
          items: [
            'Linux server (Ubuntu 22.04 LTS recommended)',
            '4 GB RAM minimum (8 GB recommended), 2 CPU cores',
            '20 GB free disk space',
          ],
        },
        {
          icon: 'Terminal',
          title: 'Software',
          items: [
            'Docker and Docker Compose (production)',
            'Node.js 22 and npm (development only)',
            'Git',
          ],
        },
        {
          icon: 'Database',
          title: 'Networking',
          items: [
            'Port 3000 (backend API)',
            'Port 8080 (frontend, production) or 5173 (frontend, development)',
            'Port 5432 for PostgreSQL and 6379 for Redis (can be internal-only)',
          ],
        },
      ],
    },
    {
      type: 'heading',
      id: 'deployment-method',
      level: 2,
      text: 'Pick a deployment method',
    },
    {
      type: 'grid-cards',
      columns: 2,
      items: [
        {
          title: 'Production (Docker Compose)',
          description: 'One install script, everything containerized. Use this unless you plan to modify the source code.',
        },
        {
          title: 'Development (npm)',
          description: 'Frontend and backend run separately with hot reload. Use this if you want to contribute or customize.',
        },
      ],
    },
    {
      type: 'heading',
      id: 'production-setup',
      level: 2,
      text: 'Production setup',
    },
    {
      type: 'heading',
      id: 'production-step-1',
      level: 3,
      text: '1. Download the install files',
    },
    {
      type: 'code',
      code: `mkdir verifywise && cd verifywise
curl -O https://raw.githubusercontent.com/verifywise-ai/verifywise/develop/install.sh`,
    },
    {
      type: 'heading',
      id: 'production-step-2',
      level: 3,
      text: '2. Edit environment variables',
    },
    {
      type: 'paragraph',
      text: "`.env.prod` is not published in the repository, so create it yourself in the same folder as `install.sh`. The installer checks every secret below and refuses to start any container while one is empty.",
    },
    {
      type: 'code',
      code: `# Database
DB_USER=verifywise
DB_PASSWORD=your-secure-password
DB_NAME=verifywise
DB_PORT=5432

# Ports published on the host
BACKEND_PORT=3000
FRONTEND_PORT=8080

# Address people use to open VerifyWise (used in email links)
FRONTEND_URL=https://verifywise.example.com

# Super admin account (password: at least 8 characters)
SUPERADMIN_EMAIL=admin@example.com
SUPERADMIN_PASSWORD=your-admin-password

# Secrets: generate each with openssl rand -base64 32
JWT_SECRET=
REFRESH_TOKEN_SECRET=
# Required: the backend refuses to start in production without it
ENCRYPTION_KEY=
ENCRYPTION_PASSWORD=
AI_GATEWAY_INTERNAL_KEY=
EVAL_SERVER_INTERNAL_KEY=

# Encryption algorithm
ENCRYPTION_ALGORITHM=aes-256-cbc`,
    },
    {
      type: 'paragraph',
      text: "Set `FRONTEND_URL` to the address people use to open VerifyWise, for example `https://verifywise.example.com`. Invitation and notification emails link to it, and without it they point to `http://localhost:5173`. You don't need `BACKEND_URL`: Compose connects the services to each other internally.",
    },
    {
      type: 'heading',
      id: 'production-step-3',
      level: 3,
      text: '3. Run the installer',
    },
    {
      type: 'code',
      code: `chmod +x ./install.sh
./install.sh`,
    },
    {
      type: 'paragraph',
      text: "The script pulls the Docker images, starts all services and then follows their logs. Press Ctrl+C to stop following the logs; the services keep running. Then open your `FRONTEND_URL` in a browser.",
    },
    {
      type: 'heading',
      id: 'development-setup',
      level: 2,
      text: 'Development setup',
    },
    {
      type: 'paragraph',
      text: "This runs frontend and backend separately with hot reload. You'll need 2 terminal windows. `npm run watch` starts the backend and the BullMQ worker together.",
    },
    {
      type: 'heading',
      id: 'dev-step-1',
      level: 3,
      text: '1. Clone and install',
    },
    {
      type: 'code',
      code: `git clone https://github.com/bluewave-labs/verifywise.git
cd verifywise

cd Clients && npm install
cd ../Servers && npm install`,
    },
    {
      type: 'heading',
      id: 'dev-step-2',
      level: 3,
      text: '2. Start PostgreSQL and Redis',
    },
    {
      type: 'paragraph',
      text: 'The easiest way is Docker containers:',
    },
    {
      type: 'code',
      code: `docker run -d --name mypostgres -p 5432:5432 \\
  -e POSTGRES_PASSWORD=your_password postgres

docker run -d --name myredis -p 6379:6379 redis

docker exec -it mypostgres psql -U postgres -c "CREATE DATABASE verifywise;"`,
    },
    {
      type: 'heading',
      id: 'dev-step-3',
      level: 3,
      text: '3. Configure and start',
    },
    {
      type: 'code',
      code: `# Copy the example environment file
cp Servers/.env.example Servers/.env

# Terminal 1: backend with auto-restart
cd Servers && npm run watch

# Terminal 2: frontend with hot reload
cd Clients && npm run dev`,
    },
    {
      type: 'paragraph',
      text: 'Before you start the backend, set `DB_PASSWORD` in `Servers/.env` to the password you gave the PostgreSQL container, and set `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD`.',
    },
    {
      type: 'paragraph',
      text: 'Frontend: `http://localhost:5173`. Backend API: `http://localhost:3000`.',
    },
    {
      type: 'heading',
      id: 'environment-config',
      level: 2,
      text: 'Environment variables reference',
    },
    {
      type: 'table',
      columns: [
        { key: 'variable', label: 'Variable', width: '200px' },
        { key: 'description', label: 'Description' },
      ],
      rows: [
        { variable: 'BACKEND_PORT', description: 'Port the API is published on, for example 3000. Required.' },
        { variable: 'FRONTEND_PORT', description: 'Port the web app is published on, for example 8080. Required.' },
        { variable: 'FRONTEND_URL', description: 'Address people use to open VerifyWise. Links in invitation and notification emails use it; when it is not set they point to http://localhost:5173' },
        { variable: 'JWT_SECRET', description: 'Secret for signing access tokens' },
        { variable: 'REFRESH_TOKEN_SECRET', description: 'Secret for signing refresh tokens' },
        { variable: 'DB_USER', description: 'PostgreSQL user' },
        { variable: 'DB_PASSWORD', description: 'PostgreSQL password. Compose passes this to the database as POSTGRES_PASSWORD, so set DB_PASSWORD, not POSTGRES_PASSWORD' },
        { variable: 'DB_NAME', description: 'Database name, for example verifywise' },
        { variable: 'SUPERADMIN_EMAIL', description: 'Email address of the super admin account, created when the database is set up' },
        { variable: 'SUPERADMIN_PASSWORD', description: 'Password for the super admin account, at least 8 characters' },
      ],
    },
    {
      type: 'heading',
      id: 'first-access',
      level: 2,
      text: 'First login',
    },
    {
      type: 'paragraph',
      text: "The first account is the super admin you set in `.env.prod` with `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD`. It is created when the database is set up. There is no registration page.",
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Open your VerifyWise URL in a browser' },
        { text: 'Log in with `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD`' },
        { text: 'In Super admin, create your organization and invite its first admin' },
        { text: 'The admin accepts the invitation from the email link and lands on the dashboard of that organization' },
      ],
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'Protect the super admin account',
      text: "The super admin account can create organizations and users. Use a strong `SUPERADMIN_PASSWORD` (at least 8 characters) and keep `.env.prod` readable only by the people who run the server.",
    },
    {
      type: 'heading',
      id: 'ssl-security',
      level: 2,
      text: 'SSL setup',
    },
    {
      type: 'paragraph',
      text: "For production, put a reverse proxy (Nginx, Caddy, or your cloud load balancer) in front of VerifyWise and terminate TLS there. Free certificates are available through Let's Encrypt.",
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Install Nginx (or Caddy) on your server' },
        { text: "Obtain a certificate for your domain (Certbot handles Let's Encrypt automatically)" },
        { text: 'Configure the proxy to forward traffic to ports 3000 (API) and 8080 (frontend)' },
        { text: 'Set `FRONTEND_URL` in `.env.prod` to your `https://` address' },
        { text: 'Apply the change: `docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.prod up -d`' },
      ],
    },
    {
      type: 'callout',
      variant: 'tip',
      title: 'Next step',
      text: 'Read the dashboard guide to learn how the interface is organized, then follow the quick start to create your first use case.',
    },
  ],
};
