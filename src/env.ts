// Load environment files before anything else reads process.env.
// First file wins: .env.local overrides .env. Without files, variables come from the process environment.
import { config } from 'dotenv';

config({ path: ['.env.local', '.env'], quiet: true });
