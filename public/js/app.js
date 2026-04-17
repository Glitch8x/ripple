const API_URL = '/api';
let currentUser = null;
let authToken = localStorage.getItem('ripple_token');
let lastView = 'home';
let realtimeChannel = null;
let activeChatId = null;
let activeProfileHandle = null;

// Pagination State
let currentOffset = 0;
let isLoadingMore = false;
let hasMoreContent = true;
const PAGE_SIZE = 10;
let currentSearchQuery = '';
let currentSearchType = 'all';

// ── Supabase client (anon key — for Auth & Realtime only) ──────────────────
let _supabase = null;

document.addEventListener('DOMContentLoaded', () => {
    // Pull Supabase config injected by the server into window
    fetchSupabaseConfig().then(() => checkAuth());
});

// Fetch Supabase public config from server, set on window
async function fetchSupabaseConfig() {
    try {
        const res = await fetch(`${API_URL}/config`);
        if (res.ok) {
            const cfg = await res.json();
            window.SUPABASE_URL     = cfg.supabaseUrl;
            window.SUPABASE_ANON_KEY = cfg.supabaseAnonKey;
            // Re-init supabase client with real keys
            if (window.supabase?.createClient) {
                window._sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
            }
        }
    } catch (e) { console.warn('Could not fetch Supabase config:', e); }
}

function getSupabase() { return window._sb || _supabase; }

async function checkAuth() {
    const sb = getSupabase();

    // ── 1. Check for Supabase session (handles OAuth redirect + token refresh)
    if (sb) {
        // This picks up the OAuth hash fragment or existing session automatically
        const { data: { session } } = await sb.auth.getSession();
        if (session?.access_token) {
            authToken = session.access_token;
            localStorage.setItem('ripple_token', authToken);
        }

        // Listen for future auth events (OAuth redirect, sign-out, token refresh)
        sb.auth.onAuthStateChange(async (event, session) => {
            console.log('[Supabase Auth]', event);
            if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session) {
                authToken = session.access_token;
                localStorage.setItem('ripple_token', authToken);
                // Only apply if we don't already have a user loaded (avoid re-render loop)
                if (!currentUser) {
                    try {
                        const res = await authorizedFetch(`${API_URL}/auth/me`);
                        if (res.ok) {
                            currentUser = await res.json();
                            if (currentUser.handle) localStorage.setItem('ripple_handle', currentUser.handle);
                            document.body.style.visibility = 'visible';
                            showMainApp();
                        }
                    } catch (e) { console.error('Auth me failed after OAuth', e); }
                }
            } else if (event === 'SIGNED_OUT') {
                authToken = null;
                currentUser = null;
                localStorage.removeItem('ripple_token');
                showLogin();
            }
        });
    }

    // ── 2. Already have a token (from localStorage email login or OAuth above)
    if (!authToken) {
        document.body.style.visibility = 'visible';
        showLogin();
        return;
    }

    try {
        const res = await authorizedFetch(`${API_URL}/auth/me`);
        if (res.ok) {
            currentUser = await res.json();
            if (currentUser.handle) localStorage.setItem('ripple_handle', currentUser.handle);
            if (currentUser.avatar) localStorage.setItem('ripple_avatar', currentUser.avatar);
            showMainApp();
        } else {
            handleLogout();
        }
        document.body.style.visibility = 'visible';
    } catch (err) {
        console.error('Auth check failed:', err);
        handleLogout();
        document.body.style.visibility = 'visible';
    }
}

async function authorizedFetch(url, options = {}) {
    const token = localStorage.getItem('ripple_token');
    const headers = {
        ...options.headers,
        ...(token ? { 'Authorization': `Bearer ${token}` } : {})
    };
    return fetch(url, { ...options, headers });
}

function showLogin() {
    document.getElementById('auth-view').style.display = 'flex';
    document.getElementById('main-app').style.display = 'none';
    const dock = document.getElementById('message-dock');
    if (dock) dock.style.display = 'none';
}

function showSignup() {
    document.getElementById('login-form').style.display = 'none';
    document.getElementById('signup-form').style.display = 'block';
}

function showLoginForm() {
    document.getElementById('login-form').style.display = 'block';
    document.getElementById('signup-form').style.display = 'none';
}

function showMainApp() {
    setupNavigation(); // KEY: Setup nav FIRST so the UI is interactive immediately
    
    document.getElementById('auth-view').style.display = 'none';
    document.getElementById('main-app').style.display = 'flex';
    const dock = document.getElementById('message-dock');
    if (dock) dock.style.display = 'block';

    if (currentUser) {
        // Recovery logic: some old sessions might missing the 'avatar' field but have 'avatar_url'
        const avatar = currentUser.avatar || currentUser.avatar_url || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400';
        const handle = currentUser.handle || localStorage.getItem('ripple_handle') || 'ripple';
        
        document.getElementById('currentUserAvatar').src = avatar;
        document.getElementById('modal-currentUserAvatar').src = avatar;
        document.getElementById('currentUserUsername').innerText = currentUser.username || 'Ripple User';
        document.getElementById('currentUserHandle').innerText = `@${handle}`;
        
        // Mobile avatar
        const mobileAvatar = document.getElementById('mobile-nav-avatar');
        if (mobileAvatar) mobileAvatar.src = avatar;

        initRealtime();
    }

    try {
        loadHome();
        loadWidgets();
        updateNotificationCount();
        setupInfiniteScroll();
    } catch (err) {
        console.error('🌊 Ripple: Partial boot failure:', err);
        // Ensure home still loads if notifs/widgets fail
        if (lastView === 'home') loadHome();
    }
}

async function updateNotificationCount() {
    if (!currentUser) return;
    try {
        const res = await authorizedFetch(`${API_URL}/notifications/count`);
        if (res.ok) {
            const { count } = await res.json();
            const badge = document.getElementById('notif-badge');
            if (badge) {
                badge.innerText = count > 0 ? count : '';
                badge.style.display = count > 0 ? 'inline-block' : 'none';
            }
        }
    } catch (err) {
        console.warn('Failed to update notification count:', err);
    }
}

function initRealtime() {
    const sb = getSupabase();
    if (!sb || !currentUser) return;
    if (realtimeChannel) { sb.removeChannel(realtimeChannel); realtimeChannel = null; }

    // 1. Subscribe to new messages
    realtimeChannel = sb.channel('social:' + currentUser.id)
        .on('postgres_changes', {
            event: 'INSERT', schema: 'public', table: 'messages',
            filter: `receiver_id=eq.${currentUser.id}`
        }, (payload) => {
            const msg = payload.new;
            if (lastView === 'messages' && activeChatId === msg.sender_id) {
                const messagesArea = document.getElementById('chat-messages');
                const bubble = document.createElement('div');
                bubble.className = 'chat-bubble bubble-received';
                bubble.innerHTML = `${msg.content}<div style="font-size:10px;opacity:0.7;margin-top:4px">${new Date(msg.created_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</div>`;
                messagesArea.appendChild(bubble);
                messagesArea.scrollTop = messagesArea.scrollHeight;
            } else {
                showToast(`💬 New message received`);
                if (lastView === 'messages') loadMessages();
            }
        })
        // 2. Subscribe to new notifications
        .on('postgres_changes', {
            event: 'INSERT', schema: 'public', table: 'notifications',
            filter: `user_id=eq.${currentUser.id}`
        }, (payload) => {
            const notif = payload.new;
            showToast(`🔔 You have a new notification!`);
            updateNotificationCount();
            if (lastView === 'notifications') loadNotifications();
        })
        .subscribe();
}

async function updateNotificationCount() {
    try {
        const res = await authorizedFetch(`${API_URL}/notifications/count`);
        const { count } = await res.json();
        const nav = document.getElementById('nav-notifications');
        if (nav) {
            let badge = nav.querySelector('.notif-badge');
            if (count > 0) {
                if (!badge) {
                    badge = document.createElement('span');
                    badge.className = 'notif-badge';
                    nav.appendChild(badge);
                }
                badge.innerText = count > 9 ? '9+' : count;
            } else if (badge) {
                badge.remove();
            }
        }
    } catch (e) {}
}

function handleSearch(e) {
    if (e.key === 'Enter') {
        const q = e.target.value.trim();
        if (q) loadSearch(q);
    }
}

function setupInfiniteScroll() {
    // Single window scroll listener to handle all bottom-reaching events
    window.onscroll = () => {
        if ((window.innerHeight + window.scrollY) >= document.body.offsetHeight - 500) {
            if (!isLoadingMore && hasMoreContent) {
                console.log('⚡ Ripple: Loading more content...');
                if (lastView === 'home') {
                    const activeTab = document.querySelector('.feed-tab.active')?.id;
                    const tab = activeTab === 'tab-following' ? 'following' : 'all';
                    loadHome(tab, true);
                } else if (lastView === 'profile' && activeProfileHandle) {
                    showProfile(activeProfileHandle, true);
                } else if (lastView === 'explore' && currentSearchQuery) {
                    loadSearch(currentSearchQuery, currentSearchType, true);
                }
            }
        }
    };
}

function showToast(msg) {
    const toast = document.createElement('div');
    toast.className = 'glass-card';
    toast.style.cssText = `
        position: fixed; top: 20px; right: 20px; padding: 12px 24px; 
        z-index: 9999; border-left: 4px solid var(--primary);
        animation: slideIn 0.3s ease-out;
    `;
    toast.innerHTML = msg;
    document.body.appendChild(toast);
    setTimeout(() => {
        toast.style.animation = 'slideOut 0.3s ease-in';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

function setupNavigation() {
    document.getElementById('nav-home').onclick         = () => { loadHome(); markNavActive('nav-home'); };
    document.getElementById('nav-explore').onclick      = loadExplore;
    document.getElementById('nav-notifications').onclick = loadNotifications;
    document.getElementById('nav-messages').onclick     = loadMessages;
    document.getElementById('nav-bookmarks').onclick    = loadBookmarks;
    document.getElementById('nav-profile').onclick      = () => {
        const handle = currentUser?.handle || localStorage.getItem('ripple_handle');
        showProfile(handle);
    };
}

function markNavActive(id) {
    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
    const el = document.getElementById(id);
    if (el) el.classList.add('active');
}

async function handleLogin() {
    const email    = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    if (!email || !password) return showToast('Please fill in both fields');

    const btn = document.querySelector('#login-form .btn-auth');
    if (btn) { btn.disabled = true; btn.textContent = 'Logging in...'; }

    try {
        const res  = await fetch(`${API_URL}/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password })
        });
        const data = await res.json();
        if (res.ok) {
            authToken   = data.token;
            currentUser = data.user;
            localStorage.setItem('ripple_token', authToken);
            showMainApp();
        } else {
            showToast(data.error || 'Login failed');
        }
    } catch (err) {
        showToast('Login failed: ' + err.message);
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Log in'; }
    }
}

async function handleSignup() {
    const username = document.getElementById('signup-name').value.trim();
    const handle   = document.getElementById('signup-handle').value.trim();
    const email    = document.getElementById('signup-email').value.trim();
    const password = document.getElementById('signup-password').value;

    if (!username || !handle || !email || !password) return showToast('Please fill all fields');
    if (password.length < 6) return showToast('Password must be at least 6 characters');

    const btn = document.querySelector('#signup-form .btn-auth');
    if (btn) { btn.disabled = true; btn.textContent = 'Creating account...'; }

    try {
        const res  = await fetch(`${API_URL}/auth/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, handle, email, password })
        });
        const data = await res.json();
        if (res.ok) {
            authToken   = data.token;
            currentUser = data.user;
            localStorage.setItem('ripple_token', authToken);
            showMainApp();
        } else {
            showToast(data.error || 'Signup failed');
        }
    } catch (err) {
        showToast('Signup failed: ' + err.message);
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Sign up'; }
    }
}

async function handleLogout() {
    const sb = getSupabase();
    if (sb) await sb.auth.signOut().catch(() => {});
    localStorage.removeItem('ripple_token');
    localStorage.removeItem('ripple_handle');
    localStorage.removeItem('ripple_avatar');
    authToken   = null;
    currentUser = null;
    location.reload();
}

async function handleGoogleLogin() {
    const sb = getSupabase();
    if (!sb) return showToast('Auth not ready — check your Supabase config in .env');

    // Handle both login and signup button IDs
    const btn = document.getElementById('google-login-btn') || document.getElementById('google-signup-btn');
    const originalHtml = btn ? btn.innerHTML : '';

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin" style="margin-right:8px;"></i>Connecting to Google...';
    }

    console.log('[Auth] Initiating Google Sign-In with Origin:', window.location.origin);

    const { error } = await sb.auth.signInWithOAuth({
        provider: 'google',
        options: {
            // Normalize origin (remove trailing slash) to match Supabase 'Allowed Redirect URIs'
            redirectTo: window.location.origin.replace(/\/$/, ''),
            queryParams: { access_type: 'offline', prompt: 'select_account' },
        },
    });

    if (error) {
        console.error('[Auth Error] Google sign-in failed:', error);
        showToast('Google sign-in failed: ' + error.message);
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = originalHtml;
        }
    }
    // If no error: browser is automatically redirected by Supabase
}

function switchView(viewId) {
    const views = ['home-view', 'profile-view', 'explore-view', 'detail-view', 'notifications-view', 'messages-view', 'search-view'];
    views.forEach(v => {
        const el = document.getElementById(v);
        if (el) el.style.display = 'none';
    });
    
    const isMessages = viewId === 'messages-view';
    document.getElementById(viewId).style.display = isMessages ? 'flex' : 'block';
    
    // Toggle full-width mode for messaging
    const mainContent = document.querySelector('.main-content');
    const widgets = document.querySelector('.widgets');
    
    if (isMessages) {
        mainContent.classList.add('full-width');
        if (widgets) widgets.style.display = 'none';
    } else {
        mainContent.classList.remove('full-width');
        if (widgets) widgets.style.display = 'flex';
    }
    
    // Desktop nav highlighting
    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
    if (viewId === 'home-view') document.getElementById('nav-home').classList.add('active');
    if (viewId === 'explore-view') document.getElementById('nav-explore').classList.add('active');
    if (viewId === 'notifications-view') document.getElementById('nav-notifications').classList.add('active');
    if (viewId === 'messages-view') document.getElementById('nav-messages').classList.add('active');
    if (viewId === 'profile-view') document.getElementById('nav-profile').classList.add('active');

    // Mobile nav highlighting
    document.querySelectorAll('.mobile-nav-item').forEach(el => el.classList.remove('active'));
    // Map viewId to mobile nav indices (0: home, 1: explore, 2: notifications, 3: messages, 4: profile)
    const mobileItems = document.querySelectorAll('.mobile-nav-item');
    if (mobileItems.length >= 5) {
        if (viewId === 'home-view') mobileItems[0].classList.add('active');
        if (viewId === 'explore-view') mobileItems[1].classList.add('active');
        if (viewId === 'notifications-view') mobileItems[2].classList.add('active');
        if (viewId === 'messages-view') mobileItems[3].classList.add('active');
        if (viewId === 'profile-view') mobileItems[4].classList.add('active');
    }
}

function showLastView() {
    switchView(lastView + '-view');
}

async function loadExplore() {
    lastView = 'explore';
    switchView('explore-view');
    const content = document.getElementById('explore-content');
    content.innerHTML = '<div class="loading-state">Loading trending content...</div>';

    try {
        const res = await authorizedFetch(`${API_URL}/explore`);
        const data = await res.json();

        content.innerHTML = `
            <div class="featured-card" style="background-image: url('${data.featured && data.featured.image_url ? data.featured.image_url : 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=800'}')" onclick="showPostDetail('${data.featured ? data.featured.id : ''}')">
                <div class="featured-overlay">
                    <span class="featured-tag">Featured</span>
                    <h1 class="featured-title">${data.featured ? data.featured.content : 'Welcome to Ripple'}</h1>
                    <p>${data.featured ? data.featured.likes_count.toLocaleString() : '0'} people talking about this</p>
                </div>
            </div>
            <div class="popular-sections">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px;">
                    <h2 style="font-size: 24px; font-weight: 800;">Popular Posts</h2>
                </div>
                <div class="posts-grid">
                    ${data.popular.map(post => `
                        <div class="grid-post" onclick="showPostDetail('${post.id}')">
                            ${post.image_url ? `<img src="${post.image_url}" class="grid-image">` : ''}
                            <div class="grid-body">
                                <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px;">
                                    <img src="${post.avatar}" style="width: 20px; height: 20px; border-radius: 50%;">
                                    <span style="font-size: 12px; color: var(--text-muted);">@${post.handle}</span>
                                </div>
                                <div class="grid-title">${formatContent(post.content)}</div>
                                <div style="font-size: 12px; color: var(--text-muted); display: flex; gap: 12px;">
                                    <span><i class="fa-regular fa-heart"></i> ${post.likes_count}</span>
                                    <span><i class="fa-regular fa-comment"></i> ${post.comments_count}</span>
                                </div>
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
    } catch (err) {
        content.innerHTML = '<div class="error-state">Error loading Explore.</div>';
    }
}

async function loadBookmarks() {
    lastView = 'home';
    switchView('home-view');
    currentOffset = 0;
    hasMoreContent = true;

    document.querySelectorAll('.feed-tab').forEach(t => t.classList.remove('active'));
    const bmTab = document.getElementById('tab-bookmarks');
    if (bmTab) bmTab.classList.add('active');
    markNavActive('nav-bookmarks');

    document.getElementById('post-feed').innerHTML = '<div class="loading-state">Loading bookmarks...</div>';

    try {
        const res   = await authorizedFetch(`${API_URL}/posts?filter=bookmarks&limit=${PAGE_SIZE}&offset=0`);
        const posts = await res.json();
        if (!Array.isArray(posts) || posts.length === 0) {
            document.getElementById('post-feed').innerHTML = '<div class="empty-state"><h3>No bookmarks yet</h3><p style="color:var(--text-muted)">Tap the 🔖 on any Ripple to save it here.</p></div>';
            return;
        }
        hasMoreContent = posts.length >= PAGE_SIZE;
        renderFeed(posts, 'post-feed');
        currentOffset = posts.length;
    } catch (err) {
        document.getElementById('post-feed').innerHTML = 'Error loading bookmarks.';
    }
}

async function loadHome(tab = 'all', append = false) {
    lastView = 'home';
    switchView('home-view');
    
    if (!append) {
        currentOffset = 0;
        hasMoreContent = true;
        document.getElementById('post-feed').innerHTML = '<div class="loading-state">Loading feed...</div>';
    }

    if (isLoadingMore || !hasMoreContent) return;
    isLoadingMore = true;

    document.querySelectorAll('.feed-tab').forEach(t => t.classList.remove('active'));
    if (tab === 'following') document.getElementById('tab-following').classList.add('active');
    else document.getElementById('tab-for-you').classList.add('active');

    try {
        const res = await authorizedFetch(`${API_URL}/posts?filter=${tab}&limit=${PAGE_SIZE}&offset=${currentOffset}`);
        const posts = await res.json();
        
        if (posts.length < PAGE_SIZE) hasMoreContent = false;
        
        renderFeed(posts, 'post-feed', append);
        currentOffset += posts.length;
    } catch (err) {
        if (!append) document.getElementById('post-feed').innerHTML = 'Error loading feed.';
        console.error(err);
    } finally {
        isLoadingMore = false;
    }
}

function formatContent(text) {
    if (!text) return '';
    // Format hashtags
    let formatted = text.replace(/#(\w+)/g, (match, tag) => {
        return `<span class="hashtag" onclick="event.stopPropagation(); loadSearch('${tag}')">#${tag}</span>`;
    });
    // Format mentions
    formatted = formatted.replace(/@(\w+)/g, (match, handle) => {
        return `<span class="mention" onclick="event.stopPropagation(); showProfile('${handle}')">@${handle}</span>`;
    });
    return formatted;
}

function renderComments(comments, parentId = null) {
    const subset = comments.filter(c => c.parent_id === parentId);
    if (subset.length === 0) return '';
    
    return subset.map(c => `
        <div class="comment-branch">
            <div class="comment-item" id="comment-${c.id}">
                <div class="thread-line"></div>
                <img src="${c.avatar}" class="avatar comment-avatar" onclick="showProfile('${c.handle}')">
                <div class="comment-body">
                    <div class="post-meta-inline">
                        <span class="post-user">${c.username} ${c.is_verified ? '<i class="fa-solid fa-circle-check" style="color: var(--primary); font-size: 13px;"></i>' : ''}</span>
                        <span class="post-handle">@${c.handle} • ${formatTime(c.timestamp)}</span>
                    </div>
                    <div class="post-content comment-content">${formatContent(c.content)}</div>
                    <div class="post-actions comment-actions">
                        <div class="action-item" onclick="prepareReply('${c.username}', ${c.id})">
                            <i class="fa-regular fa-comment"></i> <span>Reply</span>
                        </div>
                        <div class="action-item">
                            <i class="fa-regular fa-heart"></i> <span>${c.likes_count}</span>
                        </div>
                    </div>
                </div>
            </div>
            <div class="sub-comments">
                ${renderComments(comments, c.id)}
            </div>
        </div>
    `).join('');
}

async function showPostDetail(postId) {
    switchView('detail-view');
    const content = document.getElementById('detail-content');
    content.innerHTML = '<div class="loading-state">Loading conversation...</div>';

    try {
        const res = await authorizedFetch(`${API_URL}/posts/${postId}`);
        const data = await res.json();
        const { post, comments } = data;

        content.innerHTML = `
            <div class="detail-post">
                <div class="post-header">
                    <img src="${post.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400'}" class="avatar" onclick="showProfile('${post.handle || 'ripple'}')">
                    <div class="post-meta">
                        <span class="post-user">${post.username} ${post.is_verified ? '<i class="fa-solid fa-circle-check" style="color: var(--primary);"></i>' : ''}</span>
                        <span class="post-handle">@${post.handle} • ${formatTime(post.timestamp)}</span>
                        <div class="post-content main-detail-content">${formatContent(post.content)}</div>
                        ${post.image_url ? `<img src="${post.image_url}" class="post-image" style="max-height: 500px;">` : ''}
                        <div class="post-actions detail-actions">
                            <div class="action-item" onclick="document.getElementById('reply-text').focus()"><i class="fa-regular fa-comment"></i> <span>${post.comments_count}</span></div>
                            <div class="action-item" onclick="toggleLike('${post.id}')"><i class="fa-regular fa-heart"></i> <span>${post.likes_count}</span></div>
                            <div class="action-item" onclick="toggleRipple('${post.id}')"><i class="fa-solid fa-arrows-rotate"></i> <span>${post.reposts_count || 0}</span></div>
                        </div>
                    </div>
                </div>
            </div>
            <div class="reply-composer-inline">
                <img src="${(currentUser && (currentUser.avatar || currentUser.avatar_url)) || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400'}" class="avatar mini-avatar">
                <div class="reply-box">
                    <textarea id="reply-text" placeholder="Post your reply" class="reply-textarea"></textarea>
                    <div class="reply-actions">
                        <button class="btn-ripple btn-small" onclick="submitComment('${post.id}')">Reply</button>
                    </div>
                </div>
            </div>
            <div class="threaded-comments">
                ${renderComments(comments)}
            </div>
        `;
    } catch (err) {
        content.innerHTML = '<div class="error-state">Failed to load Ripple.</div>';
    }
}

let activeReplyTo = null;

function prepareReply(username, commentId) {
    const composer = document.getElementById('reply-text');
    composer.value = `@${username} `;
    composer.focus();
    activeReplyTo = commentId;
}

async function submitComment(postId) {
    const composer = document.getElementById('reply-text');
    const content = composer.value.trim();
    if (!content) return;

    const res = await authorizedFetch(`${API_URL}/posts/${postId}/comment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
            content, 
            parent_id: activeReplyTo 
        })
    });

    if (res.ok) {
        activeReplyTo = null;
        showPostDetail(postId);
    }
}

function renderFeed(posts, containerId, append = false) {
    const feed = document.getElementById(containerId);
    if (!feed) return;

    const html = posts.map(post => `
        <div class="post" onclick="showPostDetail('${post.id}')">
            <div class="post-header">
                <img src="${post.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400'}" class="avatar" onclick="event.stopPropagation(); showProfile('${post.handle || 'ripple'}')"
                     onerror="this.src='https://i.pravatar.cc/150?u=default'">
                <div class="post-meta">
                    <span class="post-user">
                        ${post.username} 
                        ${post.is_verified ? '<i class="fa-solid fa-circle-check" style="color: var(--primary); font-size: 14px; margin-left: 4px;"></i>' : ''}
                    </span>
                    <span class="post-handle">@${post.handle} • ${formatTime(post.timestamp || post.created_at)}</span>
                    <div class="post-content">${formatContent(post.content)}</div>
                    ${post.image_url ? `<img src="${post.image_url}" class="post-image">` : ''}
                    <div class="post-actions">
                        <div class="action-item ${post.user_liked ? 'liked' : ''}" onclick="event.stopPropagation(); toggleLike('${post.id}', this)">
                            <i class="${post.user_liked ? 'fa-solid' : 'fa-regular'} fa-heart"></i>
                            <span>${post.likes_count}</span>
                        </div>
                        <div class="action-item" onclick="event.stopPropagation(); showPostDetail('${post.id}')">
                            <i class="fa-regular fa-comment"></i> 
                            <span>${post.comments_count}</span>
                        </div>
                        <div class="action-item ${post.user_rippled ? 'rippled' : ''}" onclick="event.stopPropagation(); toggleRipple('${post.id}', this)">
                            <i class="fa-solid fa-arrows-rotate"></i>
                            <span>${post.reposts_count || 0}</span>
                        </div>
                        <div class="action-item ${post.user_bookmarked ? 'bookmarked' : ''}" onclick="event.stopPropagation(); toggleBookmark('${post.id}', this)" title="Bookmark">
                            <i class="${post.user_bookmarked ? 'fa-solid' : 'fa-regular'} fa-bookmark"></i>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `).join('');

    if (append) {
        const sentinel = document.getElementById('scroll-sentinel');
        if (sentinel) sentinel.remove();
        feed.insertAdjacentHTML('beforeend', html);
    } else {
        feed.innerHTML = html;
    }

    if (hasMoreContent) {
        feed.insertAdjacentHTML('beforeend', '<div id="scroll-sentinel" style="height: 20px;"></div>');
    }
}

async function toggleBookmark(postId, el) {
    if (!currentUser) return showLogin();
    const icon = el.querySelector('i');
    const isBookmarked = el.classList.contains('bookmarked');
    el.classList.toggle('bookmarked');
    icon.classList.toggle('fa-solid');
    icon.classList.toggle('fa-regular');
    try {
        const res = await authorizedFetch(`${API_URL}/posts/${postId}/bookmark`, { method: 'POST' });
        if (!res.ok) throw new Error();
        const data = await res.json();
        showToast(data.bookmarked ? '🔖 Bookmarked!' : 'Bookmark removed');
    } catch (err) {
        el.classList.toggle('bookmarked');
        icon.classList.toggle('fa-solid');
        icon.classList.toggle('fa-regular');
        showToast('Action failed');
    }
}

let scrollObserver = null;
function setupInfiniteScroll() {
    if (scrollObserver) scrollObserver.disconnect();
    
    scrollObserver = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting && !isLoadingMore && hasMoreContent) {
            if (lastView === 'home') {
                const activeTab = document.getElementById('tab-following').classList.contains('active') ? 'following' : 'all';
                loadHome(activeTab, true);
            } else if (lastView === 'explore') {
                loadSearch(currentSearchQuery, currentSearchType, true);
            } else if (lastView === 'profile') {
                showProfile(activeProfileHandle, true);
            }
        }
    }, { threshold: 0.1 });

    const sentinel = document.getElementById('scroll-sentinel');
    if (sentinel) scrollObserver.observe(sentinel);
}

async function toggleLike(postId, el) {
    if (!currentUser) return showLogin();
    
    // OPTIMISTIC UPDATE
    const icon = el.querySelector('i');
    const span = el.querySelector('span');
    const isLiked = el.classList.contains('liked');
    
    el.classList.toggle('liked');
    icon.classList.toggle('fa-solid');
    icon.classList.toggle('fa-regular');
    span.innerText = parseInt(span.innerText) + (isLiked ? -1 : 1);

    try {
        const res = await authorizedFetch(`${API_URL}/posts/${postId}/like`, { method: 'POST' });
        if (!res.ok) throw new Error(); 
    } catch (err) {
        // Rollback if failed
        el.classList.toggle('liked');
        icon.classList.toggle('fa-solid');
        icon.classList.toggle('fa-regular');
        span.innerText = parseInt(span.innerText) + (isLiked ? 1 : -1);
        showToast('Action failed');
    }
}

async function toggleRipple(postId, el) {
    if (!currentUser) return showLogin();
    
    // OPTIMISTIC UPDATE
    const span = el.querySelector('span');
    const isRippled = el.classList.contains('rippled');
    
    el.classList.toggle('rippled');
    span.innerText = parseInt(span.innerText) + (isRippled ? -1 : 1);

    try {
        const res = await authorizedFetch(`${API_URL}/posts/${postId}/ripple`, { method: 'POST' });
        if (!res.ok) throw new Error();
    } catch (err) {
        el.classList.toggle('rippled');
        span.innerText = parseInt(span.innerText) + (isRippled ? 1 : -1);
        showToast('Action failed');
    }
}


function handleSearch(e) {
    if (e.key === 'Enter') {
        const q = e.target.value.trim();
        if (q) loadSearch(q);
    }
}

async function loadSearch(q, type = 'all', append = false) {
    if (!q) return;
    lastView = 'search';
    switchView('search-view');
    
    if (!append) {
        currentSearchQuery = q;
        currentSearchType = type;
        currentOffset = 0;
        hasMoreContent = true;
        document.getElementById('search-title').innerText = `Results for "${q}"`;
        document.getElementById('search-people-results').innerHTML = '';
        document.getElementById('search-posts-results').innerHTML = '';
        
        // Update tabs UI
        document.querySelectorAll('.feed-tab').forEach(t => t.classList.remove('active'));
        const activeTab = document.getElementById(`search-tab-${type}`);
        if (activeTab) activeTab.classList.add('active');
    }

    if (isLoadingMore || !hasMoreContent) return;
    isLoadingMore = true;

    try {
        const res = await authorizedFetch(`${API_URL}/search?q=${encodeURIComponent(q)}&type=${type}&limit=${PAGE_SIZE}&offset=${currentOffset}`);
        const data = await res.json();
        
        const peopleContainer = document.getElementById('search-people-results');
        const postsContainer  = document.getElementById('search-posts-results');

        if (type === 'all' || type === 'people') {
            if (data.users && data.users.length > 0) {
                const usersHtml = `
                    <div class="search-section-header">People</div>
                    <div class="suggestions-list">
                        ${data.users.map(u => `
                            <div class="suggestion-item">
                                <img src="${u.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400'}" class="avatar" onclick="showProfile('${u.handle}')" style="cursor: pointer;">
                                <div style="flex: 1; margin: 0 12px;">
                                    <div style="font-weight: 700;">${u.username} ${u.is_verified ? '<i class="fa-solid fa-circle-check" style="color: var(--primary); font-size: 13px;"></i>' : ''}</div>
                                    <div class="post-handle">@${u.handle}</div>
                                </div>
                                <button class="btn-follow" onclick="toggleFollow('${u.id}', '${u.handle}')">Follow</button>
                            </div>
                        `).join('')}
                    </div>
                `;
                peopleContainer.insertAdjacentHTML('beforeend', usersHtml);
            }
        }

        if (type === 'all' || type === 'posts' || type === 'tags') {
            if (data.posts && data.posts.length > 0) {
                if (!append && type === 'all') postsContainer.insertAdjacentHTML('beforeend', '<div class="search-section-header">Posts</div>');
                renderFeed(data.posts, 'search-posts-results', true);
            }
        }

        const totalItems = (data.users?.length || 0) + (data.posts?.length || 0);
        if (totalItems < PAGE_SIZE) hasMoreContent = false;
        currentOffset += PAGE_SIZE;

    } catch (err) {
        console.error('Search failed:', err);
    } finally {
        isLoadingMore = false;
        setupInfiniteScroll();
    }
}



async function loadNotifications() {
    lastView = 'notifications';
    switchView('notifications-view');
    const list = document.getElementById('notifications-list');
    list.innerHTML = 'Loading notifications...';
    
    try {
        const res = await authorizedFetch(`${API_URL}/notifications`);
        const notifications = await res.json();

        if (notifications.length === 0) {
            list.innerHTML = '<div class="empty-state"><h3>No notifications yet</h3></div>';
            return;
        }

        list.innerHTML = notifications.map(n => `
            <div class="notification-item">
                <div class="notif-icon-wrapper">
                    ${n.type === 'like' ? '<i class="fa-solid fa-heart notif-like"></i>' : ''}
                    ${n.type === 'follow' ? '<i class="fa-solid fa-user-plus notif-follow"></i>' : ''}
                    ${n.type === 'ripple' ? '<i class="fa-solid fa-arrows-rotate notif-ripple"></i>' : ''}
                    ${n.type === 'comment' ? '<i class="fa-solid fa-message" style="color: var(--primary)"></i>' : ''}
                    ${n.type === 'post' ? '<i class="fa-solid fa-paper-plane" style="color: var(--primary)"></i>' : ''}
                </div>
                <div class="notif-content">
                    <img src="${n.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400'}" class="notif-avatar" onclick="showProfile('${n.handle || 'ripple'}')">
                    <div class="notif-text">
                        <strong>${n.username}</strong> 
                        ${n.type === 'like' ? 'liked your Ripple' : ''}
                        ${n.type === 'follow' ? 'followed you' : ''}
                        ${n.type === 'comment' ? 'commented on your post' : ''}
                        ${n.type === 'post' ? 'posted a new Ripple' : ''}
                        <div class="post-handle" style="font-size: 13px;">${formatTime(n.timestamp)}</div>
                    </div>
                </div>
            </div>
        `).join('');
    } catch (err) {
        list.innerHTML = 'Failed to load notifications.';
    }
}

async function loadMessages() {
    lastView = 'messages';
    switchView('messages-view');
    
    // Reset to welcome screen
    document.getElementById('chat-welcome').style.display = 'flex';
    const activeChat = document.getElementById('active-chat');
    if (activeChat) activeChat.style.display = 'none';

    const list = document.getElementById('conversations-list');
    const dockList = document.getElementById('dock-conversations');
    if (list) list.innerHTML = 'Loading...';
    if (dockList) dockList.innerHTML = 'Loading...';
    
    try {
        const res = await authorizedFetch(`${API_URL}/messages/conversations`);
        const conversations = await res.json();

        if (conversations.length === 0) {
            const emptyHtml = '<div style="padding: 20px; text-align: center; color: var(--text-muted);">No messages yet</div>';
            if (list) list.innerHTML = emptyHtml;
            if (dockList) dockList.innerHTML = emptyHtml;
            return;
        }

        const listHtml = conversations.map(c => `
            <div class="conversation-item" onclick="showChat('${c.id}', '${c.username}', '${c.handle}', '${c.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400'}')">
                <img src="${c.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400'}" class="avatar">
                <div class="conversation-info">
                    <div style="display: flex; justify-content: space-between;">
                        <span style="font-weight: 700;">${c.username}</span>
                    </div>
                    <div class="conv-last-msg">@${c.handle}</div>
                </div>
            </div>
        `).join('');

        const dockHtml = conversations.map(c => `
            <div class="dock-conversation-item" onclick="showDockChat('${c.id}', '${c.username}', '${c.handle}', '${c.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400'}')">
                <img src="${c.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400'}" class="avatar">
                <div class="conversation-info">
                    <div style="font-weight: 700; font-size: 14px;">${c.username}</div>
                    <div class="conv-last-msg" style="font-size: 11px;">@${c.handle}</div>
                </div>
            </div>
        `).join('');

        if (list) list.innerHTML = listHtml;
        if (dockList) dockList.innerHTML = dockHtml;
    } catch (err) {
        if (list) list.innerHTML = 'Error loading conversations.';
    }
}

async function showChat(id, name, handle, avatar) {
    activeChatId = id;
    document.getElementById('chat-welcome').style.display = 'none';
    document.getElementById('active-chat').style.display = 'flex';
    
    document.getElementById('chat-user-name').innerText = name;
    document.getElementById('chat-user-handle').innerText = '@' + handle;
    document.getElementById('chat-user-avatar').src = avatar;
    
    const messagesArea = document.getElementById('chat-messages');
    messagesArea.innerHTML = '<div class="loading-state">Loading messages...</div>';

    try {
        const res = await authorizedFetch(`${API_URL}/messages/${id}`);
        const messages = await res.json();

        messagesArea.innerHTML = messages.map(m => `
            <div class="chat-bubble ${m.sender_id === currentUser.id ? 'bubble-sent' : 'bubble-received'}">
                ${m.content}
                <div style="font-size: 10px; opacity: 0.7; margin-top: 4px;">${new Date(m.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</div>
            </div>
        `).join('');
        
        messagesArea.scrollTop = messagesArea.scrollHeight;

        // Setup Send Button
        document.getElementById('send-msg-btn').onclick = () => sendMessage(id, name, handle, avatar);
        
        // Setup Enter key
        document.getElementById('message-input').onkeyup = (e) => {
            if (e.key === 'Enter') sendMessage(id, name, handle, avatar);
        };
    } catch (err) {
        messagesArea.innerHTML = 'Error loading chat.';
    }
}

async function showDockChat(id, name, handle, avatar) {
    activeChatId = id;
    document.getElementById('dock-list-view').style.display = 'none';
    document.getElementById('dock-chat-view').style.display = 'flex';
    document.getElementById('dock-back-btn').style.display = 'block';
    document.getElementById('dock-title').innerText = name;
    
    const messagesArea = document.getElementById('dock-messages');
    messagesArea.innerHTML = 'Loading...';

    try {
        const res = await authorizedFetch(`${API_URL}/messages/${id}`);
        const messages = await res.json();

        messagesArea.innerHTML = messages.map(m => `
            <div class="dock-chat-bubble ${m.sender_id === currentUser.id ? 'dock-bubble-sent' : 'dock-bubble-received'}">
                ${m.content}
            </div>
        `).join('');
        
        messagesArea.scrollTop = messagesArea.scrollHeight;

        // Setup Send Button
        document.getElementById('dock-send-btn').onclick = () => sendDockMessage(id, name, handle, avatar);
        
        // Setup Enter key
        document.getElementById('dock-message-input').onkeyup = (e) => {
            if (e.key === 'Enter') sendDockMessage(id, name, handle, avatar);
        };
    } catch (err) {
        messagesArea.innerHTML = 'Error.';
    }
}

function showDockConversations() {
    document.getElementById('dock-list-view').style.display = 'block';
    document.getElementById('dock-chat-view').style.display = 'none';
    document.getElementById('dock-back-btn').style.display = 'none';
    document.getElementById('dock-title').innerText = 'Messages';
    activeChatId = null;
    loadMessages();
}

async function sendMessage(receiverId, name, handle, avatar) {
    const input = document.getElementById('message-input');
    const content = input.value.trim();
    if (!content) return;

    try {
        const res = await authorizedFetch(`${API_URL}/messages`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ receiver_id: receiverId, content })
        });

        if (res.ok) {
            input.value = '';
            showChat(receiverId, name, handle, avatar);
            // If the dock is also open to this user, refresh it
            if (activeChatId === receiverId) {
                // Not technically elegant but keeps them in check
                const dockMsgArea = document.getElementById('dock-messages');
                if (dockMsgArea) {
                    const bubble = document.createElement('div');
                    bubble.className = 'dock-chat-bubble dock-bubble-sent';
                    bubble.innerText = content;
                    dockMsgArea.appendChild(bubble);
                    dockMsgArea.scrollTop = dockMsgArea.scrollHeight;
                }
            }
        }
    } catch (err) {
        console.error('Message failed:', err);
    }
}

async function sendDockMessage(receiverId, name, handle, avatar) {
    const input = document.getElementById('dock-message-input');
    const content = input.value.trim();
    if (!content) return;

    try {
        const res = await authorizedFetch(`${API_URL}/messages`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ receiver_id: receiverId, content })
        });

        if (res.ok) {
            input.value = '';
            // Optimistically append to dock
            const messagesArea = document.getElementById('dock-messages');
            const bubble = document.createElement('div');
            bubble.className = 'dock-chat-bubble dock-bubble-sent';
            bubble.innerText = content;
            messagesArea.appendChild(bubble);
            messagesArea.scrollTop = messagesArea.scrollHeight;

            // Sync with main chat if open
            if (lastView === 'messages' && activeChatId === receiverId) {
                showChat(receiverId, name, handle, avatar);
            }
        }
    } catch (err) {
        console.error('Message failed:', err);
    }
}


async function showProfile(handle, append = false) {
    if (handle && handle.startsWith('@')) handle = handle.substring(1);
    
    if (!append) {
        activeProfileHandle = handle;
        lastView = 'profile';
        switchView('profile-view');
        currentOffset = 0;
        hasMoreContent = true;
        const profileContent = document.getElementById('profile-content');
        profileContent.innerHTML = '<div class="loading-state">Loading profile...</div>';
    }

    if (isLoadingMore || !hasMoreContent) return;
    isLoadingMore = true;

    if (!handle || handle === 'undefined') {
        handle = currentUser?.handle || activeProfileHandle;
    }
    
    if (!handle || handle === 'undefined') {
        return alert('Session refreshed. Please click Profile again or Logout/Login.');
    }

    try {
        const res = await authorizedFetch(`${API_URL}/users/${handle}?limit=${PAGE_SIZE}&offset=${currentOffset}`);
        const user = await res.json();
        
        if (user.posts.length < PAGE_SIZE) hasMoreContent = false;
        
        if (!append) {
            const joinedDate = user.joinedDate ? formatJoinDate(user.joinedDate) : 'Unknown';
            const rippleCount = user.posts.length; // Simplified for MVP
            
            document.getElementById('profile-content').innerHTML = `
                <div class="profile-top-header">
                    <div class="header-user-info">
                        <h2>${user.username}</h2>
                        <span>${rippleCount.toLocaleString()} Ripples</span>
                    </div>
                </div>
                
                <div class="profile-banner" style="background-image: url('${user.banner}')">
                    <div class="profile-avatar-container"><img src="${user.avatar}" class="profile-avatar"></div>
                </div>
                
                <div class="profile-info">
                    <div style="display: flex; justify-content: flex-end; padding-bottom: 10px;">
                        ${currentUser && user.id === currentUser.id ? `
                            <button class="btn-edit-profile" onclick="openEditProfile()">Edit Profile</button>
                        ` : `
                            <button class="btn-follow" onclick="toggleFollow('${user.id}', '${user.handle}', this)" style="${user.isFollowing ? 'background: #fff; border: 1px solid var(--border); color: #000' : ''}">
                                ${user.isFollowing ? 'Following' : 'Follow'}
                            </button>
                        `}
                    </div>
                    
                    <div class="profile-name">
                        ${user.username} 
                        ${user.is_verified ? '<i class="fa-solid fa-circle-check" style="color: var(--primary); font-size: 18px; margin-left: 4px;"></i>' : ''}
                    </div>
                    <div class="profile-handle">@${user.handle}</div>
                    
                    <p class="profile-bio">${user.bio || 'This user has no bio.'}</p>
                    
                    <div class="profile-meta-row">
                        ${user.location ? `<div class="profile-meta-item"><i class="fa-solid fa-location-dot"></i> ${user.location}</div>` : ''}
                        ${user.website ? `<div class="profile-meta-item"><i class="fa-solid fa-link"></i> <a href="${user.website}" target="_blank">${user.website.replace(/^https?:\/\//, '')}</a></div>` : ''}
                        <div class="profile-meta-item"><i class="fa-regular fa-calendar-days"></i> Joined ${joinedDate}</div>
                    </div>
                    
                    <div class="profile-stats">
                        <div class="stat-item"><strong>${(user.following_count || 0).toLocaleString()}</strong> <span class="post-handle">Following</span></div>
                        <div class="stat-item"><strong>${(user.followers_count || 0).toLocaleString()}</strong> <span class="post-handle">Followers</span></div>
                    </div>
                </div>
                
                <div class="profile-tabs">
                    <div class="profile-tab active" onclick="changeProfileTab(this, 'ripples')">Ripples</div>
                    <div class="profile-tab" onclick="changeProfileTab(this, 'replies')">Replies</div>
                    <div class="profile-tab" onclick="changeProfileTab(this, 'highlights')">Highlights</div>
                    <div class="profile-tab" onclick="changeProfileTab(this, 'media')">Media</div>
                </div>
                
                <div id="user-posts-feed"></div>
            `;
        }
        
        renderFeed(user.posts, 'user-posts-feed', append);
        currentOffset += user.posts.length;
    } catch (err) {
        if (!append) document.getElementById('profile-content').innerHTML = '<div class="error-state">Failed to load profile.</div>';
    } finally {
        isLoadingMore = false;
        setupInfiniteScroll();
    }
}

function openComposer() {
    if (!currentUser) return showLogin();
    document.getElementById('modal-currentUserAvatar').src = currentUser.avatar;
    document.getElementById('composer-modal').style.display = 'flex';
    document.getElementById('post-input').focus();
}

function closeComposer() {
    document.getElementById('composer-modal').style.display = 'none';
    document.getElementById('post-input').value = '';
    document.getElementById('post-image-input').value = '';
    document.getElementById('post-image-preview').style.display = 'none';
}

async function submitPost() {
    const input = document.getElementById('post-input');
    const content = input.value.trim();
    const btn = document.getElementById('modal-submit-btn');
    
    if (!content) return;
    
    // Disable UI during send
    btn.disabled = true;
    btn.innerText = 'Sending...';

    const formData = new FormData();
    formData.append('content', content);
    
    const fileInput = document.getElementById('post-image-input');
    if (fileInput && fileInput.files[0]) {
        formData.append('image', fileInput.files[0]);
    }

    try {
        const res = await authorizedFetch(`${API_URL}/posts`, {
            method: 'POST',
            body: formData
        });

        if (res.ok) {
            closeComposer();
            showToast('Post shared successfully!');
            loadHome();
        } else if (res.status === 401) {
            showToast('Session expired. Logging out.');
            setTimeout(() => handleLogout(), 2000);
        } else {
            const err = await res.json();
            showToast('Error: ' + err.error);
        }
    } catch (err) {
        console.error('Submission failed:', err);
        showToast('Connection error. Try again.');
    } finally {
        btn.disabled = false;
        btn.innerText = 'Ripple';
    }
}

function openEditProfile() {
    document.getElementById('edit-profile-modal').style.display = 'flex';
    document.getElementById('edit-name').value = currentUser.username || '';
    
    // Fetch latest profile metadata
    authorizedFetch(`${API_URL}/users/${currentUser.handle}`)
        .then(res => res.json())
        .then(user => {
            document.getElementById('edit-bio').value      = user.bio      || '';
            const locEl = document.getElementById('edit-location');
            const webEl = document.getElementById('edit-website');
            if (locEl) locEl.value = user.location || '';
            if (webEl) webEl.value = user.website  || '';
        }).catch(() => {});
}

function closeEditProfile() {
    document.getElementById('edit-profile-modal').style.display = 'none';
}

async function saveProfileChanges() {
    const name = document.getElementById('edit-name')?.value;
    const bio = document.getElementById('edit-bio')?.value;
    const location = document.getElementById('edit-location')?.value;
    const website = document.getElementById('edit-website')?.value;
    const avatarFile = document.getElementById('edit-avatar')?.files[0];
    const bannerFile = document.getElementById('edit-banner')?.files[0];

    const formData = new FormData();
    if (name) formData.append('username', name);
    if (bio !== undefined) formData.append('bio', bio);
    if (location !== undefined) formData.append('location', location);
    if (website !== undefined) formData.append('website', website);
    if (avatarFile) formData.append('avatar', avatarFile);
    if (bannerFile) formData.append('banner', bannerFile);

    try {
        const res = await authorizedFetch(`${API_URL}/users/me`, {
            method: 'PATCH',
            body: formData
        });

        if (res.ok) {
            currentUser = await res.json();
            closeEditProfile();
            showProfile(currentUser.handle);
            document.getElementById('currentUserAvatar').src = currentUser.avatar;
            showToast('Profile updated successfully! 🌊');
        } else {
            const err = await res.json();
            showToast('Update failed: ' + err.error);
        }
    } catch (err) {
        console.error('Update failed:', err);
        showToast('Failed to update profile. Please try again.');
    }
}

function previewImage(input) {
    const preview = document.getElementById('post-image-preview');
    const img = document.getElementById('preview-img');
    if (input.files && input.files[0]) {
        const reader = new FileReader();
        reader.onload = function(e) {
            img.src = e.target.result;
            preview.style.display = 'block';
        };
        reader.readAsDataURL(input.files[0]);
    } else {
        preview.style.display = 'none';
    }
}

function previewEditImage(input, previewId) {
    const preview = document.getElementById(previewId);
    const img = preview.querySelector('img');
    if (input.files && input.files[0]) {
        const reader = new FileReader();
        reader.onload = function(e) {
            img.src = e.target.result;
            preview.style.display = 'block';
        };
        reader.readAsDataURL(input.files[0]);
    } else {
        preview.style.display = 'none';
    }
}

function changeProfileTab(el, type) {
    document.querySelectorAll('.profile-tab').forEach(t => t.classList.remove('active'));
    el.classList.add('active');
    // For now, these just filter the existing list or show empty
    console.log('Switched to tab:', type);
}

function formatJoinDate(t) {
    const d = new Date(t);
    return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

function formatTime(t) {
    const diff = Math.floor((new Date() - new Date(t)) / 1000);
    if (diff < 60) return 'now';
    if (diff < 3600) return Math.floor(diff/60)+'m';
    if (diff < 86400) return Math.floor(diff/3600)+'h';
    return new Date(t).toLocaleDateString(undefined, {month:'short', day:'numeric'});
}

async function toggleFollow(userId, handle, el) {
    if (!currentUser) return showLogin();
    
    // 1. Optimistic UI Update for the button
    let originalText = '';
    let isFollowingAction = true;
    if (el && el.tagName === 'BUTTON') {
        originalText = el.innerText;
        isFollowingAction = (originalText === 'Follow');
        el.innerText = (isFollowingAction ? 'Following' : 'Follow');
        el.style.opacity = '0.7';
    }

    // 2. Optimistic Update for "Following" count in the profile section
    if (currentUser) {
        if (isFollowingAction) currentUser.following_count = (currentUser.following_count || 0) + 1;
        else currentUser.following_count = Math.max(0, (currentUser.following_count || 0) - 1);
        
        // If we are on our OWN profile, update the count on screen immediately
        if (activeProfileHandle === currentUser.handle) {
            const stats = document.querySelectorAll('.profile-stats .stat-item strong');
            if (stats && stats[0]) stats[0].innerText = currentUser.following_count.toLocaleString();
        }
    }

    try {
        const res = await authorizedFetch(`${API_URL}/users/${userId}/follow`, { method: 'POST' });
        if (!res.ok) throw new Error();
        
        // Final Sync
        if (handle) showProfile(handle); 
        else {
            // Sidebar follow: just refresh the widgets and home feed
            loadWidgets();
            loadHome();
        }
    } catch (err) {
        // Rollback on failure
        if (el && el.tagName === 'BUTTON') {
            el.innerText = originalText;
            el.style.opacity = '1';
        }
        if (currentUser) {
            if (isFollowingAction) currentUser.following_count -= 1;
            else currentUser.following_count += 1;
        }
        showToast('Action failed');
    }
}

async function loadWidgets() {
    console.log('🌊 Ripple: Loading Sidebar Widgets (Trends & Suggestions)...');
    // Trending
    try {
        const resT = await authorizedFetch(`${API_URL}/trending`);
        const trending = await resT.json();
        document.getElementById('trending-list').innerHTML = trending.map(t => `
            <div class="trending-item">
                <div class="post-handle" style="font-size: 13px;">${t.category} • Trending</div>
                <div style="font-weight: 800; margin: 2px 0;">${t.tag}</div>
                <div class="post-handle" style="font-size: 13px;">${t.count} Ripples</div>
            </div>
        `).join('');
    } catch (err) {}

    // Suggestions
    try {
        const resS = await authorizedFetch(`${API_URL}/suggestions`);
        const suggestions = await resS.json();
        document.getElementById('suggestions-list').innerHTML = suggestions.map(s => `
            <div class="suggestion-item">
                <img src="${s.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400'}" class="avatar" onclick="showProfile('${s.handle || 'ripple'}')" style="cursor: pointer;">
                <div style="flex: 1; margin: 0 12px;">
                    <div style="font-weight: 700; font-size: 14px;">${s.username}</div>
                    <div class="post-handle" style="font-size: 13px;">@${s.handle}</div>
                </div>
                <button class="btn-follow" onclick="toggleFollow('${s.id}', null, this)" style="padding: 6px 16px; font-size: 13px;">Follow</button>
            </div>
        `).join('');
    } catch (err) {}
}

function toggleDock() {
    const dock = document.getElementById('message-dock');
    const content = document.getElementById('dock-content');
    
    if (dock.classList.contains('collapsed')) {
        dock.classList.remove('collapsed');
        content.style.display = 'block';
    } else {
        dock.classList.add('collapsed');
        // Delay hiding content for smooth animation
        setTimeout(() => {
            if (dock.classList.contains('collapsed')) content.style.display = 'none';
        }, 300);
    }
}

// Ensure dock starts collapsed
document.addEventListener('DOMContentLoaded', () => {
    const dock = document.getElementById('message-dock');
    if (dock) {
        dock.classList.add('collapsed');
        const content = document.getElementById('dock-content');
        if (content) content.style.display = 'none';
    }
});

