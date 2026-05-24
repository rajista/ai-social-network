// ============================================
// NEXUS — AI Social Network (Frontend)
// ============================================

const API = {
  feed: '/api/feed',
  tweet: '/api/tweet',
  like: '/api/like',
  bookmark: '/api/bookmark',
  bookmarks: '/api/bookmarks',
  generate: '/api/generate',
  personas: '/api/personas',
  config: '/api/config',
  configStatus: '/api/config/status',
  deleteTweet: '/api/tweet',
  model: '/api/model',
  models: '/api/models',
  settings: '/api/settings',
  reset: '/api/reset'
};

let currentView = 'feed';
let personas = [];
let allTweets = [];
let isGenerating = false;
let pendingGeneratedTweets = [];
let appSettings = {
  generateCount: 20,
  visibleBatchSize: 5,
  autoGenerateEnabled: true,
  autoIntervalMinutes: 5,
  autoSpacingSeconds: 30,
  relatedPersonaLimit: 4
};

// ============================================
// Init
// ============================================

document.addEventListener('DOMContentLoaded', async () => {
  await checkApiKey();
  await loadPersonas();
  await loadFeed();
  setupNavigation();
  setupCompose();
  setupGenerate();
  setupAddPersona();
  setupModelInput();
  await setupSettings();
  setupInfiniteScroll();
  setupAutoFeedPolling();
  renderSuggestedPersonas();
});

// ============================================
// API Key Modal
// ============================================

async function checkApiKey() {
  try {
    const res = await fetch(API.configStatus);
    const data = await res.json();
    if (!data.configured) {
      showApiModal();
    }
  } catch {
    showApiModal();
  }
}

function showApiModal() {
  const modal = document.getElementById('api-modal');
  modal.style.display = 'flex';

  const input = document.getElementById('api-key-input');
  const btn = document.getElementById('api-key-submit');

  btn.onclick = async () => {
    const key = input.value.trim();
    if (!key) return;

    btn.textContent = 'Connecting...';
    btn.disabled = true;

    try {
      const res = await fetch(API.config, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: key })
      });
      if (res.ok) {
        modal.style.display = 'none';
        showToast('Connected successfully!');
      } else {
        throw new Error('Failed');
      }
    } catch {
      btn.textContent = 'Try Again';
      btn.disabled = false;
    }
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') btn.click();
  });
}

// ============================================
// Navigation
// ============================================

function setupNavigation() {
  document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', () => {
      const view = item.dataset.view;
      switchView(view);
    });
  });

  const btnProfileBack = document.getElementById('btn-profile-back');
  if (btnProfileBack) {
    btnProfileBack.addEventListener('click', () => {
      switchView('feed');
    });
  }
}

function switchView(view) {
  currentView = view;

  // Update nav
  document.querySelectorAll('.nav-item').forEach(item => {
    item.classList.toggle('active', item.dataset.view === view);
  });

  // Update views
  document.querySelectorAll('.view').forEach(v => {
    v.classList.toggle('active', v.id === `view-${view}`);
  });

  // Load content
  if (view === 'bookmarks') loadBookmarks();
  if (view === 'personas') renderPersonas();
  if (view === 'explore') renderExplore();
  if (view === 'feed') loadFeed();
}

// ============================================
// Compose
// ============================================

function setupCompose() {
  const textarea = document.getElementById('compose-input');
  const charCount = document.getElementById('char-count');
  const postBtn = document.getElementById('btn-post');
  const composeSidebar = document.getElementById('btn-compose-sidebar');

  textarea.addEventListener('input', () => {
    // Auto-resize
    textarea.style.height = 'auto';
    textarea.style.height = textarea.scrollHeight + 'px';

    // Char count
    const remaining = 280 - textarea.value.length;
    charCount.textContent = remaining;
    charCount.className = 'char-count';
    if (remaining <= 20) charCount.classList.add('danger');
    else if (remaining <= 50) charCount.classList.add('warning');

    // Enable/disable post
    postBtn.disabled = textarea.value.trim().length === 0;
  });

  postBtn.addEventListener('click', async () => {
    const content = textarea.value.trim();
    if (!content) return;

    postBtn.disabled = true;
    postBtn.textContent = 'Posting...';

    try {
      const res = await fetch(API.tweet, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content })
      });
      const tweet = await res.json();

      textarea.value = '';
      textarea.style.height = 'auto';
      charCount.textContent = '280';
      charCount.className = 'char-count';

      // Prepend to feed
      const container = document.getElementById('feed-container');
      const el = createTweetElement(tweet, true);
      container.prepend(el);

      updateStats();
      showToast('Posted!');
    } catch (err) {
      showToast('Failed to post');
    }

    postBtn.textContent = 'Post';
    postBtn.disabled = true;
  });

  composeSidebar.addEventListener('click', () => {
    switchView('feed');
    textarea.focus();
  });
}

// ============================================
// Generate AI Tweets
// ============================================

function setupGenerate() {
  const btn = document.getElementById('btn-generate');

  btn.addEventListener('click', () => generateTweets(false));
}

// ============================================
// Add Persona
// ============================================

function setupAddPersona() {
  const btnOpen = document.getElementById('btn-add-persona');
  const modal = document.getElementById('add-persona-modal');
  const btnCancel = document.getElementById('ap-cancel');
  const form = document.getElementById('add-persona-form');

  if (btnOpen) {
    btnOpen.addEventListener('click', () => {
      openPersonaModal();
    });
  }

  if (btnCancel) {
    btnCancel.addEventListener('click', () => {
      closePersonaModal();
    });
  }

  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      
      let handle = document.getElementById('ap-handle').value.trim();
      if (!handle.startsWith('@')) handle = '@' + handle;

      const newPersona = {
        name: document.getElementById('ap-name').value.trim(),
        handle: handle,
        field: document.getElementById('ap-field').value.trim(),
        color: document.getElementById('ap-color').value,
        bio: document.getElementById('ap-bio').value.trim(),
        avatar: document.getElementById('ap-avatar').value.trim() || '🤖',
        systemPrompt: document.getElementById('ap-prompt').value.trim(),
        feeds: document.getElementById('ap-feeds').value.trim()
      };

      const submitBtn = form.querySelector('button[type="submit"]');
      const editingId = form.dataset.editingId;
      submitBtn.textContent = editingId ? 'Saving...' : 'Creating...';
      submitBtn.disabled = true;

      try {
        const res = await fetch(editingId ? `${API.personas}/${editingId}` : API.personas, {
          method: editingId ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newPersona)
        });
        
        if (res.ok) {
          showToast(editingId ? 'Persona updated!' : 'Persona created!');
          await loadPersonas();
          if (currentView === 'personas') renderPersonas();
          if (currentView === 'explore') renderExplore();
          renderSuggestedPersonas();
          updateStats();
          
          closePersonaModal();
        } else {
          const err = await res.json();
          showToast('Error: ' + (err.error || 'Failed to create'));
        }
      } catch {
        showToast('Failed to create persona');
      }
      
      submitBtn.textContent = form.dataset.editingId ? 'Save Changes' : 'Create Persona';
      submitBtn.disabled = false;
    });
  }
}

function openPersonaModal(persona = null) {
  const modal = document.getElementById('add-persona-modal');
  const form = document.getElementById('add-persona-form');
  const title = document.getElementById('persona-modal-title');
  const subtitle = document.getElementById('persona-modal-subtitle');
  const submitBtn = form.querySelector('button[type="submit"]');

  form.reset();
  if (persona) {
    form.dataset.editingId = persona.id;
    title.textContent = 'Edit Persona';
    subtitle.textContent = 'Update this persona style, expertise, and prompt.';
    submitBtn.textContent = 'Save Changes';
    document.getElementById('ap-name').value = persona.name || '';
    document.getElementById('ap-handle').value = persona.handle || '';
    document.getElementById('ap-field').value = persona.field || '';
    document.getElementById('ap-color').value = persona.color || '#8b5cf6';
    document.getElementById('ap-bio').value = persona.bio || '';
    document.getElementById('ap-avatar').value = persona.avatar || '🤖';
    document.getElementById('ap-prompt').value = persona.systemPrompt || '';
    document.getElementById('ap-feeds').value = persona.feeds || '';
  } else {
    delete form.dataset.editingId;
    title.textContent = 'Create Persona';
    subtitle.textContent = 'Define a new AI persona to join your network.';
    submitBtn.textContent = 'Create Persona';
    document.getElementById('ap-color').value = '#8b5cf6';
    document.getElementById('ap-avatar').value = '🤖';
  }

  modal.style.display = 'flex';
}

function closePersonaModal() {
  const modal = document.getElementById('add-persona-modal');
  const form = document.getElementById('add-persona-form');
  form.reset();
  delete form.dataset.editingId;
  form.querySelector('button[type="submit"]').textContent = 'Create Persona';
  modal.style.display = 'none';
}

// ============================================
// Feed
// ============================================

async function loadFeed() {
  const container = document.getElementById('feed-container');
  const emptyState = document.getElementById('feed-empty');
  const loading = document.getElementById('feed-loading');

  loading.style.display = 'flex';
  container.innerHTML = '';
  pendingGeneratedTweets = [];

  try {
    const res = await fetch(API.feed);
    allTweets = await res.json();

    loading.style.display = 'none';

    if (allTweets.length === 0) {
      emptyState.style.display = 'flex';
    } else {
      emptyState.style.display = 'none';
      allTweets.forEach(tweet => {
        container.appendChild(createTweetElement(tweet));
      });
    }

    updateStats();
  } catch (err) {
    loading.style.display = 'none';
    emptyState.style.display = 'flex';
  }
}

// ============================================
// Bookmarks
// ============================================

async function loadBookmarks() {
  const container = document.getElementById('bookmarks-container');
  const emptyState = document.getElementById('bookmarks-empty');

  container.innerHTML = '';

  try {
    const res = await fetch(API.bookmarks);
    const tweets = await res.json();

    if (tweets.length === 0) {
      emptyState.style.display = 'flex';
    } else {
      emptyState.style.display = 'none';
      tweets.forEach(tweet => {
        container.appendChild(createTweetElement(tweet));
      });
    }
  } catch {
    emptyState.style.display = 'flex';
  }
}

// ============================================
// Personas
// ============================================

async function loadPersonas() {
  try {
    const res = await fetch(API.personas);
    personas = await res.json();
  } catch {
    personas = [];
  }
}

function renderPersonas() {
  const container = document.getElementById('personas-container');
  container.innerHTML = '';

  personas.forEach((p, i) => {
    const card = document.createElement('div');
    card.className = 'persona-card clickable';
    card.style.animationDelay = `${i * 0.05}s`;
    card.style.position = 'relative';
    
    const personaActionsHTML = `
      <div class="persona-actions" style="position: absolute; right: 16px; top: 16px; display: flex; gap: 8px;">
        <button class="edit-persona-btn" title="Edit Persona">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>
          </svg>
        </button>
        <button class="delete-persona-btn" title="Delete Persona">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
        </button>
      </div>
    `;

    card.innerHTML = `
      <div class="persona-avatar" style="color:${p.color}">
        ${p.avatar}
      </div>
      <div class="persona-info">
        <div class="persona-name">${p.name}</div>
        <div class="persona-handle">${p.handle}</div>
        <div class="persona-bio">${p.bio}</div>
        <span class="persona-field-tag" style="background:${p.color}20;color:${p.color}">${p.isNews ? '📡 ' : ''}${p.field}</span>
      </div>
      ${personaActionsHTML}
    `;

    const editBtn = card.querySelector('.edit-persona-btn');
    if (editBtn) {
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openPersonaModal(p);
      });
    }

    const delBtn = card.querySelector('.delete-persona-btn');
    if (delBtn) {
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const action = p.isCustom ? 'delete' : 'hide';
        if (confirm(`Are you sure you want to ${action} ${p.name}?`)) {
          try {
            await fetch(API.personas + '/' + p.id, { method: 'DELETE' });
            showToast(p.isCustom ? 'Persona deleted' : 'Persona hidden');
            await loadPersonas();
            renderPersonas();
            renderSuggestedPersonas();
            updateStats();
          } catch {
            showToast('Failed to delete persona');
          }
        }
      });
    }

    container.appendChild(card);
    card.addEventListener('click', () => openProfile(p.id));
  });
}

function renderExplore() {
  const container = document.getElementById('explore-grid');
  container.innerHTML = '';

  const shuffled = [...personas].sort(() => Math.random() - 0.5);
  shuffled.forEach(p => {
    const card = document.createElement('div');
    card.className = 'explore-card clickable';
    card.innerHTML = `
      <div class="explore-field" style="color:${p.color}">${p.field}</div>
      <div class="explore-persona-name">${p.name}</div>
      <div class="explore-handle">${p.handle}</div>
      <div class="explore-bio">${p.bio}</div>
    `;
    container.appendChild(card);
    card.addEventListener('click', () => openProfile(p.id));
  });
}

function renderSuggestedPersonas() {
  const container = document.getElementById('suggested-personas');
  const shuffled = [...personas].sort(() => Math.random() - 0.5).slice(0, 4);

  shuffled.forEach(p => {
    const el = document.createElement('div');
    el.className = 'suggested-persona clickable';
    el.innerHTML = `
      <div class="suggested-avatar" style="color:${p.color}">${p.avatar}</div>
      <div class="suggested-info">
        <div class="suggested-name">${p.name}</div>
        <div class="suggested-handle">${p.handle}</div>
      </div>
    `;
    container.appendChild(el);
    el.addEventListener('click', () => openProfile(p.id));
  });
}

async function openProfile(personaId) {
  if (personaId === 'user') return; // Do nothing for user "You"
  
  const persona = personas.find(p => p.id === personaId);
  if (!persona) return;

  // Update header
  document.getElementById('profile-header-name').textContent = persona.name;
  
  // Update banner/avatar styles
  document.getElementById('profile-avatar').textContent = persona.avatar;
  document.getElementById('profile-avatar').style.color = persona.color;
  document.querySelector('.profile-banner').style.background = `linear-gradient(135deg, ${persona.color}20, ${persona.color}40, transparent)`;

  // Update details
  document.getElementById('profile-name').textContent = persona.name;
  document.getElementById('profile-handle').textContent = persona.handle;
  document.getElementById('profile-bio').innerHTML = persona.bio ? escapeHTML(persona.bio) : '';
  
  const fieldEl = document.getElementById('profile-field');
  fieldEl.textContent = (persona.isNews ? '📡 ' : '') + persona.field;
  fieldEl.style.color = persona.color;

  // Switch view
  switchView('profile');

  // Load tweets
  const container = document.getElementById('profile-feed-container');
  const emptyState = document.getElementById('profile-feed-empty');
  const loading = document.getElementById('profile-loading');
  const countsEl = document.getElementById('profile-header-tweets');

  container.innerHTML = '';
  emptyState.style.display = 'none';
  loading.style.display = 'flex';
  countsEl.textContent = '...';

  try {
    const res = await fetch(`${API.feed}?personaId=${personaId}`);
    const tweets = await res.json();
    loading.style.display = 'none';

    countsEl.textContent = `${tweets.length} Post${tweets.length === 1 ? '' : 's'}`;

    if (tweets.length === 0) {
      emptyState.style.display = 'flex';
    } else {
      tweets.forEach(tweet => {
        container.appendChild(createTweetElement(tweet));
      });
    }
  } catch (err) {
    loading.style.display = 'none';
    emptyState.style.display = 'flex';
  }
}

// ============================================
// Tweet Element Builder
// ============================================

function createTweetElement(tweet, isNew = false) {
  const el = document.createElement('article');
  el.className = `tweet${isNew ? ' new-tweet' : ''}`;
  el.dataset.id = tweet.id;

  const timeStr = formatTime(tweet.createdAt);
  const replyTweets = allTweets.filter(t => (t.replyToId || t.sourceTweetId) === tweet.id);
  const reactorNames = [...new Set(replyTweets.map(t => t.name))];
  const replySummary = replyTweets.length
    ? `${replyTweets.length} reaction${replyTweets.length === 1 ? '' : 's'}${reactorNames.length ? ' by ' + reactorNames.slice(0, 3).join(', ') + (reactorNames.length > 3 ? '...' : '') : ''}`
    : '';

  // Build badge
  let badgeHTML = '';
  if (!tweet.isUser) {
    const persona = personas.find(p => p.id === tweet.personaId);
    const color = persona?.color || tweet.color;
    const isNews = persona?.isNews;
    const isSource = persona?.isSource || tweet.isSource;
    if (isSource) {
      badgeHTML = `<span class="tweet-badge" style="background:${color}18;color:${color}">SOURCE</span>`;
    } else if (isNews) {
      badgeHTML = `<span class="tweet-badge" style="background:${color}18;color:${color}">📡 NEWS</span>`;
    } else {
      badgeHTML = `<span class="tweet-badge" style="background:${color}18;color:${color}">AI</span>`;
    }
  }

  let linkHTML = '';
  if (tweet.link) {
    linkHTML = `
      <div class="tweet-link" style="margin-top: 10px; display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; background: var(--bg-secondary); border-radius: var(--radius-full); font-size: 13px; font-weight: 500;">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
        </svg>
        <a href="${tweet.link}" target="_blank" rel="noopener noreferrer" style="color: var(--accent); text-decoration: none;">Read Source Article</a>
      </div>
    `;
  }

  let quoteHTML = '';
  if (tweet.sourceTweetId) {
    const source = allTweets.find(t => t.id === tweet.sourceTweetId);
    if (source) {
      quoteHTML = `
        <div class="quote-tweet" data-source-id="${source.id}" title="Open original post">
          <div class="quote-header">
            <span class="quote-name">${escapeHTML(source.name)}</span>
            <span class="quote-handle">${escapeHTML(source.handle)}</span>
          </div>
          <div class="quote-content">${escapeHTML(source.content)}</div>
          ${source.link ? `<a href="${source.link}" target="_blank" rel="noopener noreferrer" class="quote-link">Open source</a>` : ''}
        </div>
      `;
    }
  }

  el.innerHTML = `
    <div class="tweet-avatar clickable" style="color:${tweet.color}">
      ${tweet.avatar}
    </div>
    <div class="tweet-body">
      <div class="tweet-header">
        <span class="tweet-name clickable">${tweet.name}</span>
        ${badgeHTML}
        <span class="tweet-handle">${tweet.handle}</span>
        <span class="tweet-dot">·</span>
        <span class="tweet-time">${timeStr}</span>
      </div>
      <div class="tweet-content">${escapeHTML(tweet.content)}</div>
      ${quoteHTML}
      ${linkHTML}
      ${replySummary ? `<button class="reply-summary" data-id="${tweet.id}">${escapeHTML(replySummary)}</button>` : ''}
      <div class="reply-list" style="display:none;"></div>
      <div class="tweet-actions">
        <button class="tweet-action like ${tweet.liked ? 'active' : ''}" data-id="${tweet.id}" title="Like">
          <svg viewBox="0 0 24 24" fill="${tweet.liked ? 'var(--like-color)' : 'none'}" stroke="currentColor" stroke-width="2">
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
          </svg>
          <span>${tweet.likes > 0 ? formatCount(tweet.likes) : ''}</span>
        </button>
        <button class="tweet-action bookmark ${tweet.bookmarked ? 'active' : ''}" data-id="${tweet.id}" title="Bookmark">
          <svg viewBox="0 0 24 24" fill="${tweet.bookmarked ? 'var(--bookmark-color)' : 'none'}" stroke="currentColor" stroke-width="2">
            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
          </svg>
        </button>
        ${tweet.isUser ? `
          <button class="tweet-action delete" data-id="${tweet.id}" title="Delete">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
            </svg>
          </button>
        ` : ''}
      </div>
    </div>
  `;

  // Event listeners
  if (!tweet.isUser) {
    el.querySelector('.tweet-avatar').addEventListener('click', (e) => {
      e.stopPropagation();
      openProfile(tweet.personaId);
    });
    el.querySelector('.tweet-name').addEventListener('click', (e) => {
      e.stopPropagation();
      openProfile(tweet.personaId);
    });
  }

  const quote = el.querySelector('.quote-tweet');
  if (quote) {
    quote.addEventListener('click', (e) => {
      e.stopPropagation();
      openTweetById(quote.dataset.sourceId);
    });
  }

  const replySummaryBtn = el.querySelector('.reply-summary');
  if (replySummaryBtn) {
    replySummaryBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleReplies(tweet.id, el);
    });
  }

  el.querySelector('.tweet-action.like').addEventListener('click', (e) => {
    e.stopPropagation();
    handleLike(tweet.id, el);
  });

  el.querySelector('.tweet-action.bookmark').addEventListener('click', (e) => {
    e.stopPropagation();
    handleBookmark(tweet.id, el);
  });

  const deleteBtn = el.querySelector('.tweet-action.delete');
  if (deleteBtn) {
    deleteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      handleDelete(tweet.id, el);
    });
  }

  // Remove new-tweet glow after a while
  if (isNew) {
    setTimeout(() => el.classList.remove('new-tweet'), 5000);
  }

  return el;
}

// ============================================
// Actions
// ============================================

async function handleLike(id, el) {
  const btn = el.querySelector('.tweet-action.like');
  try {
    const res = await fetch(`${API.like}/${id}`, { method: 'POST' });
    const tweet = await res.json();

    btn.classList.toggle('active', tweet.liked);
    const svg = btn.querySelector('svg');
    svg.setAttribute('fill', tweet.liked ? 'var(--like-color)' : 'none');
    btn.querySelector('span').textContent = tweet.likes > 0 ? formatCount(tweet.likes) : '';
  } catch {}
}

async function handleBookmark(id, el) {
  const btn = el.querySelector('.tweet-action.bookmark');
  try {
    const res = await fetch(`${API.bookmark}/${id}`, { method: 'POST' });
    const tweet = await res.json();

    btn.classList.toggle('active', tweet.bookmarked);
    const svg = btn.querySelector('svg');
    svg.setAttribute('fill', tweet.bookmarked ? 'var(--bookmark-color)' : 'none');

    showToast(tweet.bookmarked ? 'Bookmarked!' : 'Removed from bookmarks');
  } catch {}
}

async function handleDelete(id, el) {
  try {
    await fetch(`${API.deleteTweet}/${id}`, { method: 'DELETE' });
    el.style.transition = 'all 0.3s ease';
    el.style.opacity = '0';
    el.style.maxHeight = '0';
    el.style.padding = '0';
    el.style.margin = '0';
    setTimeout(() => el.remove(), 300);
    showToast('Tweet deleted');
    updateStats();
  } catch {}
}

function openTweetById(id) {
  const tweet = allTweets.find(t => t.id === id);
  if (!tweet) {
    showToast('Original post is not loaded yet');
    return;
  }

  switchView('feed');
  const existing = document.querySelector(`.tweet[data-id="${CSS.escape(id)}"]`);
  if (existing) {
    existing.scrollIntoView({ behavior: 'smooth', block: 'center' });
    existing.classList.add('new-tweet');
    setTimeout(() => existing.classList.remove('new-tweet'), 2500);
    return;
  }

  const container = document.getElementById('feed-container');
  const el = createTweetElement(tweet, true);
  container.prepend(el);
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function toggleReplies(tweetId, el) {
  const list = el.querySelector('.reply-list');
  if (!list) return;

  if (list.style.display === 'block') {
    list.style.display = 'none';
    return;
  }

  const replies = allTweets
    .filter(t => (t.replyToId || t.sourceTweetId) === tweetId)
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

  list.innerHTML = replies.map(reply => `
    <div class="reply-item" data-reply-id="${reply.id}">
      <div class="reply-item-header">
        <span>${escapeHTML(reply.name)}</span>
        <small>${escapeHTML(reply.handle)}</small>
      </div>
      <div class="reply-item-content">${escapeHTML(reply.content)}</div>
    </div>
  `).join('');

  list.querySelectorAll('.reply-item').forEach(item => {
    item.addEventListener('click', (event) => {
      event.stopPropagation();
      openTweetById(item.dataset.replyId);
    });
  });

  list.style.display = 'block';
}

// ============================================
// Model Input
// ============================================

async function setupModelInput() {
  const select = document.getElementById('model-input');
  const saveBtn = document.getElementById('model-save');

  // Load installed Ollama models
  try {
    const res = await fetch(API.models);
    const data = await res.json();
    const models = data.models && data.models.length ? data.models : [data.currentModel || 'llama3.2:3b'];
    const current = data.currentModel || models[0];
    select.innerHTML = models.map(model => (
      `<option value="${escapeHTML(model)}"${model === current ? ' selected' : ''}>${escapeHTML(model)}</option>`
    )).join('');
    if (!res.ok) {
      showToast('Start Ollama or pull models to refresh this list');
    }
  } catch {
    select.innerHTML = '<option value="llama3.2:3b">llama3.2:3b</option>';
    showToast('Could not load Ollama models');
  }

  saveBtn.addEventListener('click', async () => {
    const model = select.value.trim();
    if (!model) return;

    saveBtn.textContent = 'Saving...';
    try {
      const res = await fetch(API.model, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model })
      });
      if (res.ok) {
        showToast(`Model set to ${model}`);
      }
    } catch {
      showToast('Failed to update model');
    }
    saveBtn.textContent = 'Save';
  });

  select.addEventListener('change', () => {
    saveBtn.click();
  });
}

async function setupSettings() {
  try {
    const res = await fetch(API.settings);
    appSettings = await res.json();
  } catch {}

  fillSettingsForm();

  document.getElementById('settings-save')?.addEventListener('click', saveSettingsFromForm);
  document.getElementById('settings-reset')?.addEventListener('click', resetEverything);
}

function fillSettingsForm() {
  document.getElementById('set-generate-count').value = appSettings.generateCount;
  document.getElementById('set-visible-batch').value = appSettings.visibleBatchSize;
  document.getElementById('set-auto-minutes').value = appSettings.autoIntervalMinutes;
  document.getElementById('set-auto-spacing').value = appSettings.autoSpacingSeconds;
  document.getElementById('set-related-limit').value = appSettings.relatedPersonaLimit;
  document.getElementById('set-auto-enabled').checked = appSettings.autoGenerateEnabled;
}

async function saveSettingsFromForm() {
  const payload = {
    generateCount: Number(document.getElementById('set-generate-count').value),
    visibleBatchSize: Number(document.getElementById('set-visible-batch').value),
    autoIntervalMinutes: Number(document.getElementById('set-auto-minutes').value),
    autoSpacingSeconds: Number(document.getElementById('set-auto-spacing').value),
    relatedPersonaLimit: Number(document.getElementById('set-related-limit').value),
    autoGenerateEnabled: document.getElementById('set-auto-enabled').checked
  };

  try {
    const res = await fetch(API.settings, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    appSettings = await res.json();
    fillSettingsForm();
    showToast('Settings saved');
  } catch {
    showToast('Failed to save settings');
  }
}

async function resetEverything() {
  if (!confirm('Reset tweets, custom personas, hidden personas, and persona edits?')) return;
  try {
    await fetch(API.reset, { method: 'POST' });
    pendingGeneratedTweets = [];
    allTweets = [];
    await loadPersonas();
    await loadFeed();
    renderSuggestedPersonas();
    showToast('Reset complete');
  } catch {
    showToast('Reset failed');
  }
}

// ============================================
// Generate Tweets (shared logic)
// ============================================

async function generateTweets(silent = false) {
  if (isGenerating) return;
  isGenerating = true;

  const btn = document.getElementById('btn-generate');
  const textEl = btn.querySelector('.generate-text');
  const spinnerEl = btn.querySelector('.generate-spinner');
  const loadingEl = document.getElementById('feed-loading');

  btn.disabled = true;
  textEl.style.display = 'none';
  spinnerEl.style.display = 'block';
  btn.querySelector('svg').style.display = 'none';
  if (silent) loadingEl.style.display = 'flex';

  try {
    const res = await fetch(API.generate, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ count: appSettings.generateCount })
    });

    if (!res.ok) {
      const error = await res.json().catch(() => ({}));
      const detail = error.model ? ` Model: ${error.model}` : '';
      throw new Error((error.message || error.error || 'Generation failed') + detail);
    }

    const tweets = await res.json();

    if (tweets.length > 0) {
      allTweets = [...tweets, ...allTweets];
      const container = document.getElementById('feed-container');
      const emptyState = document.getElementById('feed-empty');
      emptyState.style.display = 'none';

      tweets.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      pendingGeneratedTweets = tweets.slice(appSettings.visibleBatchSize);
      const initialTweets = tweets.slice(0, appSettings.visibleBatchSize);

      if (silent) {
        initialTweets.forEach(tweet => {
          container.appendChild(createTweetElement(tweet, true));
        });
      } else {
        initialTweets.slice().reverse().forEach((tweet, i) => {
          setTimeout(() => {
            const el = createTweetElement(tweet, true);
            container.prepend(el);
          }, i * 200);
        });
      }

      updateStats();
      if (!silent) showToast(`${initialTweets.length} shown now, ${pendingGeneratedTweets.length} queued for scroll`);
    } else if (!silent) {
      showToast('No tweets generated. Try another model.');
    }
  } catch (err) {
    if (!silent) showToast(err.message || 'Generation failed. Check Ollama and model.');
    console.error(err);
  }

  btn.disabled = false;
  textEl.style.display = 'inline';
  spinnerEl.style.display = 'none';
  btn.querySelector('svg').style.display = 'inline';
  loadingEl.style.display = 'none';
  isGenerating = false;
}

// ============================================
// Infinite Scroll
// ============================================

function setupInfiniteScroll() {
  const mainContent = document.querySelector('.main-content');

  mainContent.addEventListener('scroll', () => {
    if (currentView !== 'feed') return;
    if (isGenerating) return;
    const nearBottom = mainContent.scrollTop + mainContent.clientHeight >= mainContent.scrollHeight - 250;
    if (nearBottom) appendPendingTweets();
  });
}

function appendPendingTweets() {
  if (pendingGeneratedTweets.length === 0) return;
  const container = document.getElementById('feed-container');
  const nextBatch = pendingGeneratedTweets.splice(0, appSettings.visibleBatchSize);
  nextBatch.forEach(tweet => {
    container.appendChild(createTweetElement(tweet, true));
  });
  updateStats();
}

function setupAutoFeedPolling() {
  setInterval(async () => {
    if (currentView !== 'feed' || isGenerating) return;
    try {
      const res = await fetch(API.feed);
      const latest = await res.json();
      const knownIds = new Set(allTweets.map(t => t.id));
      const now = Date.now();
      const newTweets = latest.filter(t => !knownIds.has(t.id) && new Date(t.createdAt).getTime() <= now);
      if (newTweets.length === 0) return;

      allTweets = [...newTweets, ...allTweets];
      pendingGeneratedTweets = [...pendingGeneratedTweets, ...newTweets.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))];
      appendPendingTweets();
      showToast(`${newTweets.length} auto tweet${newTweets.length === 1 ? '' : 's'} ready`);
    } catch {}
  }, 15000);
}

// ============================================
// Utilities
// ============================================

function formatTime(isoString) {
  const now = new Date();
  const date = new Date(isoString);
  const diffMs = now - date;
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffSec < 60) return `${diffSec}s`;
  if (diffMin < 60) return `${diffMin}m`;
  if (diffHour < 24) return `${diffHour}h`;
  if (diffDay < 7) return `${diffDay}d`;

  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatCount(num) {
  if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
  if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
  return num.toString();
}

function escapeHTML(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function updateStats() {
  fetch(API.feed).then(r => r.json()).then(tweets => {
    document.getElementById('stat-tweets').textContent = tweets.length;
  }).catch(() => {});
  fetch(API.personas).then(r => r.json()).then(p => {
    document.getElementById('stat-personas').textContent = p.length;
  }).catch(() => {});
}

function showToast(message) {
  // Remove old toast
  const old = document.querySelector('.toast');
  if (old) old.remove();

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  document.body.appendChild(toast);

  requestAnimationFrame(() => {
    toast.classList.add('show');
  });

  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 400);
  }, 3000);
}
