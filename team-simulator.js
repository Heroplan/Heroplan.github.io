// --- 帮助函数 (Helpers) ---

/**
 * 动态调整队伍模拟器左侧面板的高度，以适应内容，并同步到右侧面板
 */
function adjustTeamDisplayHeight() {
    const teamSimulatorDisplay = document.getElementById('team-simulator-display');
    if (!teamSimulatorDisplay || (teamSimulatorDisplay.closest('#team-simulator-wrapper') && teamSimulatorDisplay.closest('#team-simulator-wrapper').classList.contains('collapsed'))) {
        return;
    }

    requestAnimationFrame(() => {
        const desktopHeader = teamSimulatorDisplay.querySelector('.team-display-desktop-header');
        let desktopHeaderHeight = 0;
        if (desktopHeader && window.getComputedStyle(desktopHeader).display !== 'none') {
            const style = window.getComputedStyle(desktopHeader);
            desktopHeaderHeight = desktopHeader.offsetHeight + parseInt(style.marginTop) + parseInt(style.marginBottom);
        }

        const tagsSection = document.getElementById('team-tags-summary-section');
        const tagsContainer = document.getElementById('team-tags-summary-container');
        let tagsSectionHeight = 0;
        if (tagsSection && window.getComputedStyle(tagsSection).display !== 'none') {
            const style = window.getComputedStyle(tagsSection);
            tagsSectionHeight = tagsSection.offsetHeight
                + parseInt(style.marginTop) + parseInt(style.marginBottom);
        } else if (tagsContainer && window.getComputedStyle(tagsContainer).display !== 'none') {
            const style = window.getComputedStyle(tagsContainer);
            tagsSectionHeight = tagsContainer.offsetHeight
                + parseInt(style.marginTop) + parseInt(style.marginBottom);
        }

        let vLayoutHeight = 0;
        const visibleInfoCards = teamSimulatorDisplay.querySelectorAll('.team-info-slot:not([style*="display: none"])');
        const gridContainer = document.getElementById('team-display-grid');

        if (visibleInfoCards.length > 0) {
            let maxBottomPosition = 0;
            visibleInfoCards.forEach(card => {
                const bottomPosition = card.offsetTop + card.offsetHeight;
                if (bottomPosition > maxBottomPosition) {
                    maxBottomPosition = bottomPosition;
                }
            });
            vLayoutHeight = maxBottomPosition;
        } else if (gridContainer) {
            vLayoutHeight = gridContainer.offsetHeight;
        }

        const calculatedLeftPanelHeight = desktopHeaderHeight + tagsSectionHeight + vLayoutHeight + 20;
        teamSimulatorDisplay.style.minHeight = `${calculatedLeftPanelHeight}px`;

        const savedTeamsPanel = document.getElementById('saved-teams-panel');
        if (savedTeamsPanel && window.innerWidth > 900) {
            const minPanelHeight = 450;
            if (calculatedLeftPanelHeight > minPanelHeight) {
                savedTeamsPanel.style.height = `${calculatedLeftPanelHeight}px`;
            } else {
                savedTeamsPanel.style.height = '';
            }
        } else if (savedTeamsPanel) {
            savedTeamsPanel.style.height = 'auto';
        }
    });
}


/**
 * 获取英雄的技能类别数组，用于标签汇总。
 * @param {object} hero - 英雄对象。
 * @returns {string[]} 技能类别字符串数组。
 */
function getSkillTypesArray(hero) {
    if (!hero) return [];
    return getSkillTagsForHero(hero);
}


// --- 主要功能函数 ---

/**
 * 切换队伍模拟器视图的显示和隐藏。
 */
function toggleTeamSimulator() {
    state.teamSimulatorActive = !state.teamSimulatorActive;
    const isActive = state.teamSimulatorActive; // 使用变量判断是开启还是关闭

    // 如果要“激活”队伍模拟器，并且抽奖模拟器当前是“激活”的，则先调用关闭函数把它关掉。
    if (isActive && state.lotterySimulatorActive) {
        LotterySimulator.toggle();
    }
    const { teamSimulatorWrapper, headerInfoContainer, heroTableView, wantedMissionView, farmingGuideView, chatSimulatorView, myTeamsTabBtn, sharedTeamsTabBtn } = uiElements;

    if (state.teamSimulatorActive) {
        headerInfoContainer.classList.add('hidden');
        uiElements.donationlistcontainer.classList.add('hidden');
        if (teamSimulatorWrapper) teamSimulatorWrapper.classList.remove('hidden');
        heroTableView.classList.remove('hidden');
        wantedMissionView.classList.add('hidden');
        farmingGuideView.classList.add('hidden');
        if (chatSimulatorView) chatSimulatorView.classList.add('hidden');
        // 进抽屉前**清空所有筛选**（名字、星级、平衡档、各种临时视图…）：否则抽屉拿到的是
        // "上一次筛选 ∩ 收藏"，会莫名其妙少一批英雄。清空后再把范围设成收藏 ⇒ 正确的"全部收藏"。
        resetAllFilters();
        state.multiSelectFilters.filterScope = ['favorites'];
        updateFilterButtonUI('filterScope');
        applyFiltersAndRender();
        renderActiveTabList();
        setMainViewHistory('teamSimulator');
        document.body.classList.add('team-mode-active');
        window.dispatchEvent(new Event('donation-marquee-sync'));

    } else {
        headerInfoContainer.classList.remove('hidden');
        if (!isDonateHidden()) uiElements.donationlistcontainer.classList.remove('hidden');
        if (teamSimulatorWrapper) teamSimulatorWrapper.classList.add('hidden');
        state.multiSelectFilters.filterScope = ['all'];
        updateFilterButtonUI('filterScope');
        applyFiltersAndRender();
        document.body.classList.remove('team-mode-active');
        window.dispatchEvent(new Event('donation-marquee-sync'));
        // 主动退出 ⇒ 地址回到列表（带条件，见 special-views.js::syncViewUrlAfterToggle）
        if (typeof syncViewUrlAfterToggle === 'function') syncViewUrlAfterToggle();
    }
    // 按钮红态/提示统一由视图状态推导（含另外四个视图按钮的互斥复位）
    if (typeof refreshMainViewButtons === 'function') refreshMainViewButtons();
    syncTeamActionButtons();
}

/**
 * 从 localStorage 二进制读取已保存队伍，并兼容迁移旧 Cookie 数据。
 * @returns {Array} 队伍对象数组。
 */
function getSavedTeams() {
    const NEW_KEY = 'savedTeams_binary';

    // 1. 优先读二进制存储
    const binaryStr = localStorage.getItem(NEW_KEY);
    if (binaryStr !== null) {
        return binaryStr ? decodeTeamsFromBinary(binaryStr) : [];
    }

    // 2. 迁移旧 Cookie 数据
    try {
        const teams = getCookieJSON('savedTeams', null);
        if (Array.isArray(teams)) {
            if (teams.length > 0) {
                localStorage.setItem(NEW_KEY, encodeTeamsToBinary(teams));
            } else {
                localStorage.setItem(NEW_KEY, '');
            }
            console.log('已存队伍已迁移到二进制格式');
            // 清除旧 Cookie，避免重复迁移
            deleteCookie('savedTeams');
            return teams;
        }
    } catch (e) {
        console.error("从Cookie迁移已存队伍失败", e);
    }

    // 3. 全新用户：初始化为空
    localStorage.setItem(NEW_KEY, '');
    return [];
}

/**
 * 将队伍列表保存到 localStorage 二进制格式。
 * @param {Array} teams - 要保存的队伍对象数组。
 */
function saveTeams(teams) {
    const NEW_KEY = 'savedTeams_binary';
    try {
        if (!teams || teams.length === 0) {
            localStorage.setItem(NEW_KEY, '');
            return;
        }
        localStorage.setItem(NEW_KEY, encodeTeamsToBinary(teams));
    } catch (e) {
        console.error("保存队伍到 localStorage 失败", e);
    }
}

/**
 * 清空当前正在配置的队伍阵容。
 */
function clearTeamDisplay() {
    state.teamSlots = Array(5).fill(null);
    renderTeamDisplay();
}

/**
 * 将一个已保存的队伍加载到模拟器中进行显示和编辑。
 * @param {object} teamToShow - 要显示的队伍对象。
 */
function displayTeamInSimulator(teamToShow) {
    const newTeamSlots = Array(5).fill(null);
    const defaultSettings = {
        lb: uiElements.filterInputs.defaultLimitBreakSelect.value,
        talent: uiElements.filterInputs.defaultTalentSelect.value,
        strategy: uiElements.filterInputs.defaultTalentStrategySelect.value,
        manaPriority: uiElements.filterInputs.defaultManaPriorityCheckbox.checked
    };

    teamToShow.heroes.forEach((heroIdentifier, index) => {
        if (heroIdentifier && index < 5) {
            const hero = resolveHeroByIdentity(heroIdentifier);
            if (hero) {
                newTeamSlots[index] = {
                    instanceId: state.teamMemberInstanceCounter++,
                    hero: hero,
                };
            }
        }
    });

    state.teamSlots = newTeamSlots;
    renderTeamDisplay();

    const teamSimulatorWrapper = document.getElementById('team-simulator-wrapper');
    if (teamSimulatorWrapper && window.innerWidth <= 900 && !teamSimulatorWrapper.classList.contains('collapsed')) {
        window.scrollTo(0, 200);
    }
}

/**
 * 将一个英雄添加到队伍的第一个空位。
 * @param {object} hero - 要添加的英雄对象。
 */
function addHeroToTeam(hero) {
    const emptySlotIndex = state.teamSlots.findIndex(slot => slot === null);
    if (emptySlotIndex !== -1) {
        const defaultSettings = {
            lb: uiElements.filterInputs.defaultLimitBreakSelect.value,
            talent: uiElements.filterInputs.defaultTalentSelect.value,
            strategy: uiElements.filterInputs.defaultTalentStrategySelect.value,
            manaPriority: uiElements.filterInputs.defaultManaPriorityCheckbox.checked
        };
        const teamMember = {
            instanceId: state.teamMemberInstanceCounter++,
            hero: hero,
        };
        state.teamSlots[emptySlotIndex] = teamMember;
        renderTeamDisplay();
    }
}

/**
 * 渲染左侧的队伍配置区域（5个英雄槽位和信息卡）。
 */
function renderTeamDisplay() {
    const teamDisplayGrid = document.getElementById('team-display-grid');
    if (!teamDisplayGrid) return;

    // 检查是否显示技能类别
    const showSkillTypesInTeam = getCookie('showSkillTypesInTeam') !== 'false';

    for (let i = 0; i < 5; i++) {
        const slot = state.teamSlots[i];
        const hero = slot ? slot.hero : null;
        const pos = i + 1;
        const heroSlot = teamDisplayGrid.querySelector(`.team-hero-slot[data-pos="${pos}"]`);
        const infoSlot = teamDisplayGrid.querySelector(`.team-info-slot[data-info-pos="${pos}"]`);
        if (!heroSlot || !infoSlot) continue;

        // 清理旧内容
        heroSlot.innerHTML = '';
        infoSlot.innerHTML = '';
        heroSlot.classList.remove('filled');
        infoSlot.style.display = 'none';
        heroSlot.removeAttribute('data-instance-id');
        infoSlot.removeAttribute('data-instance-id');

        if (hero) {
            // --- 处理有英雄的槽位 ---
            heroSlot.classList.add('filled');
            heroSlot.dataset.instanceId = slot.instanceId;

            // ▼▼▼使用新的HTML结构来添加背景色▼▼▼
            const avatarContainer = document.createElement('div');
            avatarContainer.className = `sim-hero-avatar-container ${getColorGlowClass(hero.elementId)}`;
            avatarContainer.style.width = '60px';
            avatarContainer.style.height = '60px';

            const avatarBackground = document.createElement('div');
            avatarBackground.className = 'hero-avatar-background';
            avatarBackground.style.background = getHeroColorLightGradient(hero.elementId);

            const avatar = document.createElement('img');
            avatar.src = hero.heroId ? `imgs/hero_icon/${hero.heroId}.webp` : getLocalImagePath(hero.image);
            avatar.className = 'hero-avatar-image';
            avatar.alt = hero.name;

            avatarContainer.appendChild(avatarBackground);
            avatarContainer.appendChild(avatar);
            heroSlot.appendChild(avatarContainer);
            // 根据设置决定是否显示技能文本
            if (showSkillTypesInTeam) {
                const tags = getSkillTagsForHero(hero);
                const tagsArray = Array.isArray(tags) ? tags : (typeof tags === 'string' ? tags.split(',').map(t => t.trim()) : []);

                const iconsHtml = tagsArray.map(tag => {
                    const chineseKey = tag;   // 标签本来就是 CN 键

                    // 2. 移除文件名中的斜杠等特殊字符
                    const sanitizedFilename = chineseKey.replace(/\//g, '');

                    // 3. 构建单个图标HTML
                    return `<img loading="lazy" src="imgs/skill/${sanitizedFilename}.webp" decoding="async" 
                      class="skill-icon" 
                      alt="${tag}" 
                      title="${tag}">`;
                }).join('');

                infoSlot.innerHTML = `<div class="team-hero-name">${getFormattedHeroNameHTML(hero)}</div>
                          <div class="team-hero-skills">${iconsHtml || (i18n[state.currentLang].none || 'None')}</div>`;
            } else {
                infoSlot.innerHTML = `<div class="team-hero-name">${getFormattedHeroNameHTML(hero)}</div>`;
            }
            infoSlot.dataset.instanceId = slot.instanceId;
            infoSlot.style.display = 'block';

            if (state.swapModeActive) {
                const actionIcon = document.createElement('div');
                actionIcon.className = 'hero-action-icon';
                actionIcon.textContent = (i === state.selectedForSwapIndex) ? '✖' : '🔄';
                actionIcon.classList.add((i === state.selectedForSwapIndex) ? 'remove-hero-icon' : 'swap-hero-icon');
                actionIcon.dataset.action = (i === state.selectedForSwapIndex) ? 'remove' : 'swap';
                actionIcon.dataset.index = i;
                heroSlot.appendChild(actionIcon);
            }
        } else {
            // --- 处理空槽位 ---
            if (state.swapModeActive) {
                const actionIcon = document.createElement('div');
                actionIcon.className = 'hero-action-icon empty-slot-target-icon';
                actionIcon.textContent = '⬆️';
                actionIcon.title = '移到此处';
                actionIcon.dataset.action = 'move';
                actionIcon.dataset.index = i;
                heroSlot.appendChild(actionIcon);
            }
        }
    }
    updateTeamTags();
    syncTeamActionButtons();
    adjustTeamDisplayHeight();
}

/**
 * 同步队伍操作按钮的可用状态：
 * 空阵容时「保存队伍」不可用，避免主操作按钮一直高亮。
 */
function syncTeamActionButtons() {
    const saveBtn = document.getElementById('save-team-btn');
    const clearBtn = document.getElementById('clear-team-btn');
    if (!saveBtn && !clearBtn) return;
    const hasHero = Array.isArray(state.teamSlots) && state.teamSlots.some(slot => slot && slot.hero);
    [saveBtn, clearBtn].forEach(btn => {
        if (!btn) return;
        btn.disabled = !hasHero;
        btn.classList.toggle('disabled', !hasHero);
        btn.setAttribute('aria-disabled', String(!hasHero));
    });
}

/**
 * 更新队伍的技能标签汇总区域，并使用正确的、统一的排序逻辑，且根据来源条件显示图标。
 */
function updateTeamTags() {
    const summaryContainer = document.getElementById('team-tags-summary-container');
    const summarySection = document.getElementById('team-tags-summary-section');
    if (!summaryContainer) return;

    const tagCounts = {};
    let teamHasHeroes = state.teamSlots.some(s => s && s.hero);

    // 检查是否显示技能类别
    const showSkillTypesInTeam = getCookie('showSkillTypesInTeam') !== 'false';

    if (!teamHasHeroes || !showSkillTypesInTeam) {
        summaryContainer.innerHTML = '';
        summaryContainer.style.display = 'none';
        if (summarySection) summarySection.style.display = 'none';
        return;
    }

    summaryContainer.style.display = 'flex';
    if (summarySection) summarySection.style.display = 'block';
    state.teamSlots.forEach(slot => {
        if (slot && slot.hero) {
            getSkillTypesArray(slot.hero).forEach(tag => {
                tagCounts[tag] = (tagCounts[tag] || 0) + 1;
            });
        }
    });

    const uniqueTags = Object.keys(tagCounts);

    // 技能标签排序：先按分类优先级，同分类内按 sort_order.json 的自定义顺序，最后按语言字典序
    const priorityCategories = ["基础技能", "特殊效果", "增益效果", "负面效果"];
    const orderArrays = {
        "基础技能": Lang.sortOrder('skillTag_base'),
        "特殊效果": Lang.sortOrder('skillTag_special'),
        "增益效果": Lang.sortOrder('skillTag_buff'),
        "负面效果": Lang.sortOrder('skillTag_debuff')
    };

    uniqueTags.sort((a, b) => {
        const categoryA = state.skillTagToCategoryMap[a];
        const categoryB = state.skillTagToCategoryMap[b];
        const priorityA = categoryA ? priorityCategories.indexOf(categoryA) : -1;
        const priorityB = categoryB ? priorityCategories.indexOf(categoryB) : -1;

        if (priorityA !== -1 || priorityB !== -1) {
            if (priorityA !== priorityB) return priorityA - priorityB;
            const sortOrder = orderArrays[categoryA];
            if (sortOrder) {
                const keyA = a;
                const keyB = b;
                const indexA = sortOrder.indexOf(keyA);
                const indexB = sortOrder.indexOf(keyB);
                if (indexA !== -1 || indexB !== -1) {
                    if (indexA === indexB) return 0;
                    return indexA !== -1 ? (indexB !== -1 ? indexA - indexB : -1) : 1;
                }
            }
        }

        return a.localeCompare(b);
    });

    const sortedTags = uniqueTags;

    // --- 条件渲染逻辑 ---
    if (sortedTags.length === 0) {
        summaryContainer.innerHTML = `<div class="no-tags-message">${i18n[state.currentLang].noTeamTags}</div>`;
    } else {
        summaryContainer.innerHTML = sortedTags.map(tag => {
            const count = tagCounts[tag];
            const countHTML = count > 1 ? `<span class="tag-count">x${count}</span>` : '';

            // 图标查找只依赖 tag 值本身，用一个代表性类型（skillTag_base）取图标
            const iconSrc = getIconForFilter('skillTag_base', tag);
            const iconHTML = iconSrc ? `<img loading="lazy" src="${iconSrc}" decoding="async" class="option-icon" alt="" onerror="this.style.display='none'"/>` : '';

            return `<span class="team-tag-item">${iconHTML}${tag}${countHTML}</span>`;
        }).join('');
    }
}


/**
 * 根据当前激活的标签页（我的队伍/分享的队伍）渲染列表。
 */
function renderActiveTabList() {
    const { myTeamsTabBtn, sharedTeamsTabBtn } = uiElements;
    if (!myTeamsTabBtn) return;

    if (sharedTeamsTabBtn.classList.contains('active')) {
        renderSavedTeams(state.sharedTeamsDataFromUrl, true);
    } else {
        renderSavedTeams(getSavedTeams(), false);
    }
}

/**
 * 渲染右侧的“已存队伍”或“分享的队伍”列表。
 * @param {Array} teams - 要渲染的队伍数组。
 * @param {boolean} isSharedView - 是否为分享视图。
 */
function renderSavedTeams(teams, isSharedView = false) {
    const savedTeamsList = document.getElementById('saved-teams-list');
    if (!savedTeamsList) return;

    savedTeamsList.innerHTML = '';
    const langDict = i18n[state.currentLang];

    if (!teams || teams.length === 0) {
        savedTeamsList.innerHTML = `<p style="text-align: center; color: var(--md-sys-color-primary);">${langDict[isSharedView ? 'noTeamsToShare' : 'noSavedTeams']}</p>`;
        return;
    }

    const myTeams = getSavedTeams();
    teams.forEach((team, index) => {
        const row = document.createElement('div');
        row.className = 'saved-team-row is-clickable';

        // ▼▼▼使用新的HTML结构来添加背景色▼▼▼
        let avatarsHTML = team.heroes.map(id => {
            if (!id) return `<div class="saved-team-avatar" style="border: 1px dashed var(--md-sys-color-outline); width: 36px; height: 36px; display: inline-block;"></div>`;
            const hero = resolveHeroByIdentity(id);
            if (hero) {
                const imageSrc = `imgs/hero_icon/${hero.heroId}.webp`;
                return `
                    <div class="saved-team-avatar-container ${getColorGlowClass(hero.elementId)}" title="${hero.name}">
                        <div class="saved-team-avatar-background" style="background: ${getHeroColorLightGradient(hero.elementId)};"></div>
                        <img loading="lazy" src="${imageSrc}" decoding="async" class="saved-team-avatar-image" alt="${hero.name}">
                    </div>
                `;
            } else {
                return `<div class="saved-team-avatar" style="border: 1px dashed var(--md-sys-color-error); width: 36px; height: 36px; display: inline-block;">?</div>`;
            }
        }).join('');

        let buttonHTML = '';
        if (isSharedView) {
            const isImported = myTeams.some(myTeam => myTeam.name === team.name && JSON.stringify(myTeam.heroes) === JSON.stringify(team.heroes));
            buttonHTML = `<button class="action-button ${isImported ? 'disabled' : 'import-team-btn'}" data-team-index="${index}">${langDict[isImported ? 'importedBtn' : 'importTeamBtn']}</button>`;
        } else {
            buttonHTML = `<button class="remove-team-btn" data-team-index="${index}" title="${langDict.removeTeamBtnTitle}">✖</button>`;
        }

        row.innerHTML = `
            <div class="team-row-main-content">
                <div class="saved-team-name" title="${escapeHtml(team.name)}">${escapeHtml(team.name)}</div>
                <div class="saved-team-avatars">${avatarsHTML}</div>
            </div>
            ${buttonHTML}`;

        row.addEventListener('click', (e) => {
            if (e.target.closest('button')) return;
            displayTeamInSimulator(team);
        });

        savedTeamsList.appendChild(row);
    });

    if (isSharedView) {
        savedTeamsList.querySelectorAll('.import-team-btn').forEach(button => {
            button.addEventListener('click', (e) => {
                e.stopPropagation();
                const teamIndex = parseInt(button.dataset.teamIndex, 10);
                const teamToImport = JSON.parse(JSON.stringify(state.sharedTeamsDataFromUrl[teamIndex]));
                if (!teamToImport) return;
                let currentMyTeams = getSavedTeams();
                currentMyTeams.push(teamToImport);
                saveTeams(currentMyTeams);
                alert(langDict.importSuccess(teamToImport.name));
                renderSavedTeams(state.sharedTeamsDataFromUrl, true);
            });
        });
    } else {
        savedTeamsList.querySelectorAll('.remove-team-btn').forEach(button => {
            button.addEventListener('click', (e) => {
                e.stopPropagation();
                const teamIndex = parseInt(button.dataset.teamIndex, 10);
                let teams = getSavedTeams();
                const teamToRemove = teams[teamIndex];
                if (teamToRemove && window.confirm(langDict.confirmRemoveTeam(teamToRemove.name))) {
                    teams.splice(teamIndex, 1);
                    saveTeams(teams);
                    renderActiveTabList();
                }
            });
        });
    }
}

/**
 * 进入英雄交换模式。
 * @param {number} index - 被选中的英雄的索引。
 */
function enterSwapMode(index) {
    state.swapModeActive = true;
    state.selectedForSwapIndex = index;
    renderTeamDisplay();
}

/**
 * 退出英雄交换模式。
 */
function exitSwapMode() {
    state.swapModeActive = false;
    state.selectedForSwapIndex = -1;
    renderTeamDisplay();
}

// ==================== 队伍二进制编码/解码 ====================

/**
 * 将队伍数组编码为二进制 Base64 URL 字符串
 * @param {Array} teams - [{ name, heroes: [heroId|null, ...] }]
 * @returns {string}
 */
function encodeTeamsToBinary(teams) {
    if (!teams || teams.length === 0) return '';

    const encoder = new TextEncoder();
    const parts = [];

    // 版本号
    parts.push(new Uint8Array([1]));

    // 队伍数量（大端 2 字节）
    const countBuf = new Uint8Array(2);
    new DataView(countBuf.buffer).setUint16(0, teams.length, false);
    parts.push(countBuf);

    teams.forEach(team => {
        const nameBytes = encoder.encode(team.name || '');
        const nameLenBuf = new Uint8Array(2);
        new DataView(nameLenBuf.buffer).setUint16(0, nameBytes.length, false);
        parts.push(nameLenBuf);
        parts.push(nameBytes);

        // 固定 5 个英雄槽位
        const heroes = team.heroes || [];
        for (let i = 0; i < 5; i++) {
            const heroId = heroes[i];
            let index = 0;
            if (heroId) {
                const hero = resolveHeroByIdentity(heroId);
                if (hero) index = hero.originalIndex + 1; // +1 避免 0 与空位冲突
            }
            const indexBuf = new Uint8Array(2);
            new DataView(indexBuf.buffer).setUint16(0, index, false);
            parts.push(indexBuf);
        }
    });

    // 合并所有部分
    const totalLength = parts.reduce((sum, p) => sum + p.length, 0);
    const payload = new Uint8Array(totalLength);
    let offset = 0;
    parts.forEach(p => { payload.set(p, offset); offset += p.length; });

    // 追加 CRC32
    const crc = crc32(payload);
    const finalBuffer = new Uint8Array(payload.length + 4);
    finalBuffer.set(payload);
    new DataView(finalBuffer.buffer).setUint32(payload.length, crc, false);

    return base64UrlEncode(finalBuffer);
}

/**
 * 从二进制 Base64 URL 字符串解码为队伍数组
 * @param {string} binaryStr
 * @returns {Array} [{ name, heroes: [heroId|null, ...] }]
 */
function decodeTeamsFromBinary(binaryStr) {
    if (!binaryStr) return [];

    try {
        const buffer = base64UrlDecode(binaryStr);
        const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
        let offset = 0;

        const version = view.getUint8(offset); offset += 1;
        const teamCount = view.getUint16(offset, false); offset += 2;

        const payloadLength = buffer.length - 4;
        const storedCrc = view.getUint32(payloadLength, false);
        const payload = new Uint8Array(buffer.buffer, buffer.byteOffset, payloadLength);
        const calculatedCrc = crc32(payload);
        if (storedCrc !== calculatedCrc) {
            console.warn('队伍二进制数据 CRC 校验失败');
            return [];
        }

        const decoder = new TextDecoder();
        const teams = [];

        for (let t = 0; t < teamCount; t++) {
            const nameLen = view.getUint16(offset, false); offset += 2;
            const nameBytes = new Uint8Array(buffer.buffer, buffer.byteOffset + offset, nameLen);
            const name = decoder.decode(nameBytes);
            offset += nameLen;

            const heroes = [];
            for (let i = 0; i < 5; i++) {
                const index = view.getUint16(offset, false); offset += 2;
                if (index === 0) {
                    heroes.push(null);
                } else {
                    const hero = state.allHeroes.find(h => h.originalIndex === index - 1);
                    if (hero) {
                        heroes.push(heroIdentity(hero));
                    } else {
                        heroes.push(null);
                    }
                }
            }
            teams.push({ name, heroes });
        }
        return teams;
    } catch (e) {
        console.error('解码队伍二进制失败', e);
        return [];
    }
}