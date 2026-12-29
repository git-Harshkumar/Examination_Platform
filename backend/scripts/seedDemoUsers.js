const bcrypt = require('bcryptjs');
const pool = require('../src/config/db');

async function seed() {
  try {
    const adminHash = await bcrypt.hash('admin123', 10);
    const studentHash = await bcrypt.hash('student123', 10);

    await pool.query(`
      INSERT INTO users (name, email, password_hash, role)
      VALUES
        ('Admin User',    'admin@exam.com',   $1, 'admin'),
        ('Student One',   'student@exam.com', $2, 'student')
      ON CONFLICT (email) DO NOTHING;
    `, [adminHash, studentHash]);

    console.log('✅ Demo users seeded:');
    console.log('   Admin   → admin@exam.com   / admin123');
    console.log('   Student → student@exam.com / student123');
  } catch (err) {
    console.error('❌ Seed failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

seed();
