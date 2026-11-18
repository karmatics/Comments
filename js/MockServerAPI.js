class MockServerAPI {
  constructor() {
    this.db = { users: [], threads: { main: [] } }; // Changed comments to threads map
    this.currentUser = null;

    this.serverUserManager = {
      usersByNormalizedName: new Map(),
      usersById: new Map(),
      _normalizeName: (name) =>
        (name || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, ''),
      getOrCreateUser: (displayName) => {
        if (!displayName || !displayName.trim()) {
          throw new Error('Invalid username. Name cannot be empty.');
        }
        const normalized = this.serverUserManager._normalizeName(displayName);
        const existingUsers =
          this.serverUserManager.usersByNormalizedName.get(normalized) || [];

        const existingUser = existingUsers.find(
          (u) => u.displayName === displayName
        );

        if (existingUser) {
          if (normalized === 'rob' && !existingUser.avatarUrl) {
            existingUser.avatarUrl =
              'https://recursi.dev/userThumbnails/rob1.png';
            existingUser.avatarUrlL =
              'https://recursi.dev/userThumbnails/rob1_L.png';
          }
          return existingUser;
        }

        const suffix = existingUsers.length + 1;
        const id = `${normalized}${suffix}`;
        const newUser = {
          id,
          displayName,
          normalizedName: normalized,
          suffix,
        };

        if (normalized === 'rob') {
          newUser.avatarUrl = 'https://recursi.dev/userThumbnails/rob1.png';
          newUser.avatarUrlL = 'https://recursi.dev/userThumbnails/rob1_L.png';
        }

        existingUsers.push(newUser);
        this.serverUserManager.usersByNormalizedName.set(
          normalized,
          existingUsers
        );
        this.serverUserManager.usersById.set(id, newUser);
        this.db.users.push(newUser);
        return newUser;
      },
      reset: () => {
        this.serverUserManager.usersByNormalizedName.clear();
        this.serverUserManager.usersById.clear();
      },
    };

    this.initialized = this._seedInitialData();
  }

  _simulateNetworkDelay(resolveValue, delay = 0) {
      if (!delay || delay <= 0) {
        return Promise.resolve(resolveValue);
      }
      return new Promise((resolve) => {
        setTimeout(() => resolve(resolveValue), delay);
      });
    }

  async _seedInitialData() {
      this.db = { users: [], threads: {}, threadMeta: {} };
      this.currentUser = null;

      if (typeof CommunityOracle !== 'undefined') {
        const profiles = CommunityOracle.getAllProfiles();
        this.db.users = profiles.map(p => ({
          id: p.id,
          displayName: p.name,
          normalizedName: p.name.toLowerCase().replace(/[^a-z0-9]/g, ''),
          suffix: p.tag,
          reputation: p.reputation,
          badges: p.badges || []
        }));
      } else {
        this.db.users = [
          { id: 'u_rob', displayName: 'Rob Brown', suffix: 1001, reputation: 0.98, badges: ['Architect', 'Verified'] },
          { id: 'u_sarah', displayName: 'Sarah', suffix: 1002, reputation: 0.88, badges: ['Top Reviewer'] },
          { id: 'u_dave1', displayName: 'Dave', suffix: 1042, reputation: 0.72, badges: ['Contributor'] },
          { id: 'u_dave2', displayName: 'Dave', suffix: 1005, reputation: 0.65, badges: ['Active'] },
          { id: 'u_alex', displayName: 'Alex', suffix: 1088, reputation: 0.45, badges: ['Probationary'] }
        ];
      }

      let loadedFromStorage = false;
      if (typeof localStorage !== 'undefined') {
        try {
          const raw = localStorage.getItem('comments_local_db_v1');
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
              if (Array.isArray(parsed.users) && parsed.users.length > 0) {
                const knownIds = new Set(this.db.users.map(u => u.id));
                parsed.users.forEach(u => { if (!knownIds.has(u.id)) this.db.users.push(u); });
              }
              this.db.threads = parsed.threads || {};
              this.db.threadMeta = parsed.threadMeta || {};
              if (parsed.currentUserId) {
                this.currentUser = this.db.users.find(u => u.id === parsed.currentUserId) || this.db.users[0];
              }
              loadedFromStorage = true;
            }
          }
        } catch (e) {}
      }

      const now = Date.now();
      if (!this.db.threads['main']) {
        this.db.threads['main'] = [
          {
            id: 'c_seed_1',
            userId: 'u_rob',
            text: 'Welcome to the unified Comments system. Identity and web-of-trust reputation are now governed directly by CommunityOracle.',
            timestamp: new Date(now - 7200000).toISOString(),
            prominence: 98,
            score: 28,
            children: [
              {
                id: 'c_seed_2',
                userId: 'u_sarah',
                text: 'Notice that upvotes are weighted by reputation weight. A vote from an Architect carries more prominence than unverified accounts.',
                timestamp: new Date(now - 5400000).toISOString(),
                prominence: 88,
                score: 14,
                children: []
              }
            ]
          }
        ];
      }

      // One-time seamless migration of active legacy notes into real Comment threads
      if (typeof localStorage !== 'undefined' && !localStorage.getItem('comments_migrated_legacy_notes_v1')) {
        try {
          const rawCad = localStorage.getItem('cadplan_item_notes_v1');
          const rawCmt = localStorage.getItem('comments_item_notes_v1');
          const combined = Object.assign({}, rawCad ? JSON.parse(rawCad) : {}, rawCmt ? JSON.parse(rawCmt) : {});
          Object.values(combined).forEach(arr => {
            if (!Array.isArray(arr)) return;
            arr.forEach(n => {
              if (!n || n.status === 'resolved' || !n.text) return;
              const dId = n.dossierId || 'Document';
              const pId = n.pageId || 'overview';
              const bId = n.blockId || 'block';
              const tId = `doc_${dId}_${pId}_${bId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
              this.db.threads[tId] = this.db.threads[tId] || [];
              if (!this.db.threads[tId].some(c => c.id === n.id)) {
                this.db.threads[tId].push({
                  id: n.id,
                  userId: 'u_rob',
                  text: n.text,
                  timestamp: new Date(n.timestamp || now).toISOString(),
                  prominence: 95,
                  children: []
                });
              }
              this.db.threadMeta[tId] = this.db.threadMeta[tId] || {
                threadId: tId,
                dossierId: dId,
                pageId: pId,
                blockId: bId,
                enclosingBlockId: n.enclosingBlockId || null,
                blockPreview: n.blockPreview || '',
                xpath: n.xpath || null,
                tagName: n.tagName || null,
                status: 'active',
                updatedAt: n.timestamp || now
              };
            });
          });
          localStorage.setItem('comments_migrated_legacy_notes_v1', 'true');
        } catch (e) {}
      }

      if (!this.currentUser) {
        this.currentUser = this.db.users[0] || { id: 'u_rob', displayName: 'Rob Brown', suffix: 1001, reputation: 0.98 };
      }
      if (!loadedFromStorage) {
        this._persistDb();
      }
    }
  async getThreadData(threadId = 'main') {
    await this.initialized;

    // Auto-initialize thread if it doesn't exist in mock
    if (!this.db.threads[threadId]) {
      this.db.threads[threadId] = [];
    }

    const data = {
      success: true,
      users: JSON.parse(JSON.stringify(this.db.users)),
      comments: JSON.parse(JSON.stringify(this.db.threads[threadId])),
    };
    return this._simulateNetworkDelay(data);
  }

  async getOrCreateUser(displayName) {
    await this.initialized;
    try {
      const user = this.serverUserManager.getOrCreateUser(displayName);
      this.currentUser = user; // Set the 'session' user
      return this._simulateNetworkDelay({
        success: true,
        user: JSON.parse(JSON.stringify(user)),
      });
    } catch (error) {
      return this._simulateNetworkDelay({
        success: false,
        error: error.message,
      });
    }
  }

  async postComment({ parentId, userId, text, threadId = 'main', meta = null }) {
      await this.initialized;
      if (!userId || !text) {
        return this._simulateNetworkDelay({
          success: false,
          error: 'User and text are required.'
        });
      }

      if (!this.db.threads[threadId]) {
        this.db.threads[threadId] = [];
      }

      const newComment = {
        id: `comment-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        userId: userId,
        text: text,
        timestamp: new Date().toISOString(),
        prominence: 85,
        children: []
      };

      if (parentId) {
        const findParent = (nodes) => {
          for (const node of nodes) {
            if (node.id === parentId) return node;
            const found = findParent(node.children || []);
            if (found) return found;
          }
          return null;
        };
        const parent = findParent(this.db.threads[threadId]);
        if (parent) {
          parent.children.push(newComment);
        } else {
          return this._simulateNetworkDelay({
            success: false,
            error: 'Parent comment not found.'
          });
        }
      } else {
        this.db.threads[threadId].push(newComment);
      }

      const prevMeta = this.db.threadMeta[threadId] || {};
      this.db.threadMeta[threadId] = {
        ...prevMeta,
        ...(meta || {}),
        threadId,
        status: 'active',
        updatedAt: Date.now()
      };

      this._persistDb();
      return this._simulateNetworkDelay({
        success: true,
        comment: JSON.parse(JSON.stringify(newComment))
      });
    }
  async rebuildAndSeed() {
    this.initialized = this._seedInitialData();
    await this.initialized;
    return this._simulateNetworkDelay({ success: true });
  }

  async getCurrentUser() {
    await this.initialized;
    // Simulate checking for a session cookie and returning the user if found.
    return this._simulateNetworkDelay({
      success: true,
      user: this.currentUser,
    });
  }

  async updateUserDisplayName(displayName) {
    await this.initialized;
    if (!this.currentUser) {
      return this._simulateNetworkDelay({
        success: false,
        error: 'Not logged in.',
      });
    }

    // This logic mirrors what the server should do
    const newNormalized = displayName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

    if (newNormalized !== this.currentUser.normalizedName) {
      return this._simulateNetworkDelay({
        success: false,
        error: `Cannot change base name from "${this.currentUser.normalizedName}" to "${newNormalized}".`,
      });
    }

    // Find the user in the "database" and update them
    const userInDb = this.db.users.find((u) => u.id === this.currentUser.id);
    if (userInDb) {
      userInDb.displayName = displayName;
    }

    // Update the "session" user
    this.currentUser.displayName = displayName;

    return this._simulateNetworkDelay({
      success: true,
      user: JSON.parse(JSON.stringify(this.currentUser)),
    });
  }

  async _parseSampleComments(text) {
    const posts = [];
    // Split by the separator and filter out empty strings that result from splits at the start/end of the file.
    const blocks = text
      .split(
        '======================================================================'
      )
      .filter((b) => b.trim());

    for (const block of blocks) {
      const lines = block.trim().split('\n');
      const post = {};
      const contentLines = [];
      let inContent = false;

      for (const line of lines) {
        if (
          line.startsWith(
            '----------------------------------------------------------------------'
          )
        ) {
          inContent = true;
          continue;
        }

        if (inContent) {
          contentLines.push(line);
        } else {
          const [key, ...valueParts] = line.split(':');
          const value = valueParts.join(':').trim();
          if (key === 'POST ID') post.id = value;
          else if (key === 'USER') post.user = value;
          else if (key === 'DATE')
            post.timestamp = new Date(value).toISOString();
          else if (key === 'REPLY TO')
            post.parentId = value === 'none' ? null : value;
        }
      }
      post.text = contentLines.join('\n').trim();
      posts.push(post);
    }
    return posts;
  }

  async adminSeedComment(data) {
    console.warn(
      '[MockServerAPI] adminSeedComment called on Mock API. This should only happen on Live.'
    );
    return this.postComment(data);
  }

  async registerUser(email, password, displayName) {
    await this.initialized;
    return this.getOrCreateUser(displayName); // Simulate registration with existing mock logic
  }

  async loginUser(email, password) {
    await this.initialized;
    if (this.db.users.length > 0) {
      this.currentUser = this.db.users[0]; // Simulate login as first available mock user
      return this._simulateNetworkDelay({
        success: true,
        user: this.currentUser,
      });
    }
    return this._simulateNetworkDelay({
      success: false,
      error: 'No users found in mock database.',
    });
  }

  async submitRating(payload) {
    return this._simulateNetworkDelay({ success: true }); // Fake success for mock mode
  }

  async setPassword(email, password) {
    await this.initialized;
    if (!this.currentUser) {
      return this._simulateNetworkDelay({
        success: false,
        error: 'Not logged in.',
      });
    }
    // In mock mode, just store email on the current user
    this.currentUser.email = email;
    return this._simulateNetworkDelay({
      success: true,
      user: JSON.parse(JSON.stringify(this.currentUser)),
    });
  }

  static getSharedInstance() {
      if (!globalThis._sharedMockServerAPI) {
        globalThis._sharedMockServerAPI = new MockServerAPI();
      }
      return globalThis._sharedMockServerAPI;
    }

  static subscribe(fn) {
      if (!MockServerAPI._subscribers) MockServerAPI._subscribers = new Set();
      MockServerAPI._subscribers.add(fn);
      return () => MockServerAPI._subscribers.delete(fn);
    }

  static _notifySubscribers(detail = {}) {
      if (!MockServerAPI._subscribers) return;
      MockServerAPI._subscribers.forEach(fn => {
        try { fn(detail); } catch (e) {}
      });
    }

  _persistDb() {
      if (typeof localStorage === 'undefined') return;
      try {
        const payload = {
          users: this.db.users || [],
          threads: this.db.threads || {},
          threadMeta: this.db.threadMeta || {},
          currentUserId: this.currentUser?.id || null
        };
        localStorage.setItem('comments_local_db_v1', JSON.stringify(payload));
      } catch (e) {}
      MockServerAPI._notifySubscribers({ source: 'mock-db' });
    }

  async editComment(commentId, userId, newText, threadId = 'main') {
      await this.initialized;
      const list = this.db.threads[threadId] || [];
      const findNode = (nodes) => {
        for (const n of nodes) {
          if (n.id === commentId) return n;
          const f = findNode(n.children || []);
          if (f) return f;
        }
        return null;
      };
      const target = findNode(list);
      if (!target) return { success: false, error: 'Comment not found.' };
      if (userId && target.userId !== userId) return { success: false, error: 'You can only edit your own comments.' };
      target.text = newText;
      target.editedAt = new Date().toISOString();
      if (this.db.threadMeta[threadId]) {
        this.db.threadMeta[threadId].updatedAt = Date.now();
      }
      this._persistDb();
      return { success: true, comment: JSON.parse(JSON.stringify(target)) };
    }

  async deleteComment(commentId, userId, threadId = 'main') {
      await this.initialized;
      const list = this.db.threads[threadId] || [];
      const removeFrom = (nodes) => {
        for (let i = 0; i < nodes.length; i++) {
          const n = nodes[i];
          if (n.id === commentId) {
            if (userId && n.userId !== userId) return { ok: false, error: 'You can only delete your own comments.' };
            if (n.children && n.children.length > 0) {
              n.isDeleted = true;
              n.text = '[message deleted]';
            } else {
              nodes.splice(i, 1);
            }
            return { ok: true };
          }
          if (n.children && n.children.length > 0) {
            const res = removeFrom(n.children);
            if (res) return res;
          }
        }
        return null;
      };
      const res = removeFrom(list);
      if (!res) return { success: false, error: 'Comment not found.' };
      if (!res.ok) return { success: false, error: res.error };

      if (list.length === 0 && this.db.threadMeta[threadId]) {
        delete this.db.threadMeta[threadId];
      }
      this._persistDb();
      return { success: true };
    }

  async setThreadStatus(threadId, status = 'resolved') {
      await this.initialized;
      this.db.threadMeta[threadId] = this.db.threadMeta[threadId] || { threadId };
      this.db.threadMeta[threadId].status = status;
      this.db.threadMeta[threadId].updatedAt = Date.now();
      this._persistDb();
      return { success: true, status };
    }

  async registerThreadMeta(threadId, meta = {}) {
      await this.initialized;
      if (!threadId) return;
      this.db.threadMeta[threadId] = {
        ...(this.db.threadMeta[threadId] || {}),
        ...meta,
        threadId
      };
    }

  async getAllThreadsSummary(filterDossier = null) {
      await this.initialized;
      const countTree = (nodes) => {
        let c = 0;
        (nodes || []).forEach(n => {
          if (!n.isDeleted) c++;
          c += countTree(n.children || []);
        });
        return c;
      };
      const flattenTree = (nodes, depth = 0, out = []) => {
        (nodes || []).forEach(n => {
          if (!n.isDeleted) {
            const u = this.db.users.find(x => x.id === n.userId);
            out.push({
              id: n.id,
              userId: n.userId,
              authorName: u?.displayName || 'Rob Brown',
              text: n.text,
              timestamp: n.timestamp,
              depth
            });
          }
          flattenTree(n.children || [], depth + 1, out);
        });
        return out;
      };

      const summaries = [];
      for (const [tId, nodes] of Object.entries(this.db.threads || {})) {
        const count = countTree(nodes);
        if (count === 0) continue;
        const meta = this.db.threadMeta[tId] || {};
        if (!meta.dossierId && !tId.startsWith('doc_')) continue;
        if (filterDossier && meta.dossierId && meta.dossierId !== filterDossier) continue;

        const flat = flattenTree(nodes);
        summaries.push({
          threadId: tId,
          dossierId: meta.dossierId || 'Comments',
          pageId: meta.pageId || 'overview',
          blockId: meta.blockId || tId,
          enclosingBlockId: meta.enclosingBlockId || null,
          blockPreview: meta.blockPreview || '',
          xpath: meta.xpath || null,
          tagName: meta.tagName || null,
          status: meta.status || 'active',
          updatedAt: meta.updatedAt || Date.now(),
          commentCount: count,
          comments: flat
        });
      }

      return summaries.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    }
}



// Clean globalThis export for Luno environment
globalThis.MockServerAPI = MockServerAPI;
if (typeof module !== 'undefined' && module.exports) module.exports = MockServerAPI;
