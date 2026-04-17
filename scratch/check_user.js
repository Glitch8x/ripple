require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

async function checkUser() {
  const email = 'osikokhai@gmail.com';
  console.log(`Checking user: ${email}...`);
  
  const { data: { users }, error } = await supabase.auth.admin.listUsers();
  
  if (error) {
    console.error('Error listing users:', error);
    return;
  }
  
  const user = users.find(u => u.email === email);
  if (user) {
    console.log('User found!');
    console.log('ID:', user.id);
    console.log('Last sign in:', user.last_sign_in_at);
  } else {
    console.log('User NOT found in Auth table.');
  }
}

checkUser();
