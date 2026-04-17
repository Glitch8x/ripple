require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

async function run() {
    const { data: profiles, error } = await supabase.from('profiles').select('id, username, handle');
    if (error) console.error(error);
    console.log(profiles);
}
run();
