import { db, migrate } from '../db.js';

const ran = migrate();
console.log(ran.length ? `[db] applied: ${ran.join(', ')}` : '[db] schema is up to date');
db.close();
