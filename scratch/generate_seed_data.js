require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

// Use command line argument or fallback
const args = process.argv.slice(2);
const handleArg = args.find(a => a.startsWith('--handle='));
const globalArg = args.includes('--global');
const mainUserHandle = handleArg ? handleArg.split('=')[1] : 'blesseddontmiss';

const dummyImages = [
    'https://images.unsplash.com/photo-1518770660439-4636190af475?w=800',
    'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=800',
    'https://images.unsplash.com/photo-1469474968028-56623f02e42e?w=800',
    'https://images.unsplash.com/photo-1470071131384-001b85755536?w=800',
    'https://images.unsplash.com/photo-1447752875215-b2761acb3c5d?w=800',
    'https://images.unsplash.com/photo-1501785888041-af3ef285b470?w=800',
    'https://images.unsplash.com/photo-1433086326494-c30ef29674a8?w=800'
];

const mockFriends = [
    { handle: 'sarahw',    username: 'Sarah Wilson', avatar: 'https://i.pravatar.cc/150?u=sarah', bio: 'Coffee lover & photographer ☕', verified: true },
    { handle: 'devguru',   username: 'Dev Guru',     avatar: 'https://i.pravatar.cc/150?u=dev',   bio: 'Code is poetry. #webdev', verified: false },
    { handle: 'cryptokai', username: 'Crypto Kai',   avatar: 'https://i.pravatar.cc/150?u=kai',   bio: 'Building the future of finance 🚀', verified: true },
    { handle: 'janedoe',   username: 'Jane Doe',     avatar: 'https://i.pravatar.cc/150?u=jane',  bio: 'Adventurer & UI Designer ✨', verified: false },
    { handle: 'ariver',    username: 'Alex River',   avatar: 'https://i.pravatar.cc/150?u=alex',  bio: 'Nature enthusiast 🌲', verified: false },
    { handle: 'tech_titan', username: 'Tech Titan',   avatar: 'https://i.pravatar.cc/150?u=tech',  bio: 'Silicon Valley Insider 💻', verified: true }
];

const chatMessages = [
    "Hey! Are you seeing these new Ripple updates? The UI is looking sharp!",
    "Just saw your latest post, love the vibe. 🌊",
    "We should definitely catch up soon. Coffee next week?",
    "Did you see the news about the new framework? Wild stuff.",
    "Ripple is definitely the next big thing. #SocialFuture",
    "Hope you're having a great day! ✨",
    "Sent you that document we talked about."
];

async function seedUser(userId, handle, username) {
    console.log(`💬 Seeding @${handle} with conversations...`);
    
    // Get Mock Account IDs
    const { data: teamUsers } = await supabase
      .from('profiles')
      .select('id, handle')
      .in('handle', ['ripple', 'sarahw', 'devguru']);
    
    if (!teamUsers || teamUsers.length === 0) return;

    const team = teamUsers.find(u => u.handle === 'ripple')?.id;
    const sarah = teamUsers.find(u => u.handle === 'sarahw')?.id;
    const dev = teamUsers.find(u => u.handle === 'devguru')?.id;

    const dms = [];
    if (team) {
        dms.push({
            sender_id: team, receiver_id: userId, content: `Welcome to Ripple, @${handle}! 🌊 We're thrilled to have you here.`,
            created_at: new Date(Date.now() - 3600000).toISOString()
        });
    }
    if (sarah) {
        dms.push({
            sender_id: sarah, receiver_id: userId, content: `Hey @${handle}! Just saw you joined. Love the vibe here already! ✨`,
            created_at: new Date(Date.now() - 1800000).toISOString()
        });
    }
    if (dev) {
        dms.push({
            sender_id: dev, receiver_id: userId, content: `Welcome, @${handle}! Build something cool today! 💻`,
            created_at: new Date(Date.now() - 900000).toISOString()
        });
    }

    if (dms.length > 0) {
        await supabase.from('messages').insert(dms);
    }
}

async function seed() {
    if (globalArg) {
        console.log('🌍 GLOBAL SEEDING MODE: Starting "Universal Welcome Package" for ALL users...');
        const { data: allUsers } = await supabase.from('profiles').select('id, handle, username');
        if (!allUsers) return console.error('❌ Could not fetch users.');

        for (const user of allUsers) {
            // Check if they already have messages
            const { count } = await supabase.from('messages').select('*', { count: 'exact', head: true }).or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`);
            if (count === 0) {
                await seedUser(user.id, user.handle, user.username);
            }
        }
        console.log(`✅ Global Success! All ${allUsers.length} users now have a welcome experience.`);
        return;
    }

    console.log('🌊 Starting Social Seeding process...');

    // 1. Get Main User
    const { data: mainUser } = await supabase.from('profiles').select('*').eq('handle', mainUserHandle).single();
    if (!mainUser) return console.error('❌ Could not find main user:', mainUserHandle);

    // 2. Get/Create Ripple Team Account
    const teamHandle = 'ripple';
    let teamId;
    const { data: teamP } = await supabase.from('profiles').select('id').eq('handle', teamHandle).maybeSingle();
    if (teamP) {
        teamId = teamP.id;
    } else {
        const { data: teamAuth } = await supabase.auth.admin.createUser({
            email: 'team@ripple.com', password: 'password123', email_confirm: true,
            user_metadata: { username: 'Ripple Team', handle: teamHandle }
        });
        teamId = teamAuth.user.id;
        await supabase.from('profiles').upsert({ id: teamId, username: 'Ripple Team', handle: teamHandle, is_verified: true, avatar: 'https://i.pravatar.cc/150?u=ripple_team' });
    }

    // 3. Process Friends
    console.log('👥 Establishing mutual follows and chats for 6 friends...');
    const friendsWithIds = [];
    for (const f of mockFriends) {
        let fid;
        const { data: existing } = await supabase.from('profiles').select('id').eq('handle', f.handle).maybeSingle();
        if (existing) {
            fid = existing.id;
        } else {
            const { data: fAuth } = await supabase.auth.admin.createUser({
                email: `${f.handle}@dummy-ripple.com`, password: 'password123', email_confirm: true,
                user_metadata: { username: f.username, handle: f.handle, avatar_url: f.avatar }
            });
            fid = fAuth.user.id;
        }

        await supabase.from('profiles').upsert({
            id: fid, username: f.username, handle: f.handle, avatar: f.avatar, bio: f.bio, is_verified: f.verified
        });

        // Mutual Follow
        await supabase.from('follows').upsert([{ follower_id: mainUser.id, following_id: fid }], { onConflict: 'follower_id,following_id' });
        await supabase.from('follows').upsert([{ follower_id: fid, following_id: mainUser.id }], { onConflict: 'follower_id,following_id' });

        friendsWithIds.push({ ...f, id: fid });
    }

    // 4. Update Main User Counts
    await supabase.from('profiles').update({ followers_count: 6, following_count: 6 }).eq('id', mainUser.id);

    // 5. Generate Conversations
    console.log(`💬 Filling @${mainUserHandle}'s inbox with conversations...`);
    const dms = [];
    for (const friend of friendsWithIds) {
        const msgIdCount = 3 + Math.floor(Math.random() * 4); 
        for (let i = 0; i < msgIdCount; i++) {
            const isFromFriend = i % 2 === 0;
            const content = chatMessages[Math.floor(Math.random() * chatMessages.length)];
            dms.push({
                sender_id: isFromFriend ? friend.id : mainUser.id,
                receiver_id: isFromFriend ? mainUser.id : friend.id,
                content: i === 0 ? `Hey @${mainUser.handle}! ${content}` : content,
                created_at: new Date(Date.now() - ((msgIdCount - i) * 3600000)).toISOString(),
                is_read: i < msgIdCount - 1
            });
        }
    }
    await supabase.from('messages').insert(dms);

    // 6. Generate Posts
    const teamPosts = [
        { user_id: teamId, content: 'Welcome to Ripple! 🌊 Your home for fluid social interaction.', is_featured: true },
        { user_id: teamId, content: 'Ripple Tip: Bookmark posts to see them later! 🔖', is_featured: true },
        { user_id: teamId, content: 'The new mobile view is out! 📱✨', is_featured: true }
    ];
    const { data: insertedTeamPosts } = await supabase.from('posts').insert(teamPosts).select();

    // 7. Friend Posts & Notifications
    const posts = [];
    for (const friend of friendsWithIds) {
        const postCount = 1 + Math.floor(Math.random() * 2);
        for (let j = 0; j < postCount; j++) {
            const hasImage = Math.random() > 0.4;
            posts.push({
                user_id: friend.id,
                content: `Just posted a new Ripple! #${friend.handle} #vibes`,
                image_url: (hasImage && dummyImages.length > 0) ? dummyImages[Math.floor(Math.random() * dummyImages.length)] : null,
                likes_count: Math.floor(Math.random() * 100),
                comments_count: Math.floor(Math.random() * 20),
                reposts_count: Math.floor(Math.random() * 15),
                created_at: new Date(Date.now() - (j * 86400000)).toISOString()
            });
        }
    }
    const { data: insertedPosts } = await supabase.from('posts').insert(posts).select();

    const notifs = [];
    friendsWithIds.forEach(friend => {
        notifs.push({ user_id: mainUser.id, actor_id: friend.id, type: 'follow' });
    });
    
    if (insertedPosts) {
        insertedPosts.forEach((p, idx) => {
            if (idx % 2 === 0) {
                notifs.push({ user_id: mainUser.id, actor_id: p.user_id, type: 'ripple', post_id: p.id });
            }
        });
    }
    if (insertedTeamPosts) {
        notifs.push({ user_id: mainUser.id, actor_id: teamId, type: 'like', post_id: insertedTeamPosts[0].id });
    }
    await supabase.from('notifications').insert(notifs);

    console.log(`✅ Success! @${mainUserHandle} is now fully simulated.`);
}

seed();
