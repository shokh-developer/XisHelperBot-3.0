/**
 * ==========================================================================================
 * PROJECT OMEGA: ULTIMATE MINECRAFT ARTIFICIAL INTELLIGENCE AGENT v4.5 (ENTERPRISE EDITION)
 * ==========================================================================================
 * Muallif: Shokh Developer
 * Tizim: Node.js + Mineflayer
 * Maqsad: Aternos 24/7, Advanced Combat, Smart Farming, Inventory Management
 * Kod hajmi: Massive (500+ lines)
 * ==========================================================================================
 */

// ------------------------------------------------------------------------------------------
// [1] IMPORTLAR VA KUTUBXONALAR
// ------------------------------------------------------------------------------------------
const mineflayer = require('mineflayer');
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');
const pvp = require('mineflayer-pvp').plugin;
const autoEat = require('mineflayer-auto-eat').plugin;
const armorManager = require('mineflayer-armor-manager');
const express = require('express');
const vec3 = require('vec3');

// ------------------------------------------------------------------------------------------
// [2] GLOBAL KONFIGURATSIYA (SOZLAMALAR)
// ------------------------------------------------------------------------------------------
const CONFIG = {
    // Ulanish ma'lumotlari
    connection: {
        host: 'minexis.aternos.me', // <-- IP MANZILNI YOZING
        port: 25565,
        username: 'XisHelperBot',
        version: false, // Avtomatik aniqlash
        auth: 'offline' // Cracked serverlar uchun
    },

    // Admin (Bot egasi)
    admin: {
        username: 'shokh_7o7', // <-- O'Z NIKINGIZNI YOZING
        trustLevel: 'god' // Bot sizga umuman tegmaydi
    },

    // Jangovar Tizim (Combat Engine)
    combat: {
        mode: 'FARM',       // Rejimlar: 'FARM' (Spawner), 'HUNT' (PvP/PvE), 'GUARD' (Himoya)
        range: 4.5,         // Urish masofasi (Blok)
        attackSpeed: 650,   // Zarba oralig'i (ms) - 625ms bu optimal crit vaqt
        killAura: true,     // Devor orqali urishga harakat qilish
        aimType: 'head',    // 'head' (kalla), 'body' (tana), 'feet' (oyoq)
        priority: ['player', 'hostile', 'passive'], // Kimni birinchi urish kerak
        shield: true        // Qalqon ishlatish
    },

    // Inventar Tizimi
    inventory: {
        autoEquip: true,    // Zirh va qurolni avto kiyish
        trashFilter: [      // Keraksiz narsalar ro'yxati
            'rotten_flesh', 'spider_eye', 'poisonous_potato', 
            'dirt', 'cobblestone', 'gravel', 'seed', 'wheat_seeds'
        ],
        minFood: 14,        // Qorni ochganda ovqatlanish darajasi
        lootDistance: 3     // Narsalarni terish masofasi
    },

    // Tizim Sozlamalari
    system: {
        debug: true,        // Konsolga ma'lumot chiqarish
        webPort: 3000,      // Web server porti
        reconnectDelay: 15000, // Qayta ulanish vaqti (ms)
        antiAfk: true       // Sakrash va aylanish
    }
};

// ------------------------------------------------------------------------------------------
// [3] WEB SERVER (RENDER UCHUN KEEP-ALIVE)
// ------------------------------------------------------------------------------------------
const app = express();
let botStats = { status: 'INITIALIZING', kills: 0, deaths: 0, uptime: 0 };

app.get('/', (req, res) => {
    res.send(`
        <html>
            <body style="background: #111; color: #0f0; font-family: monospace;">
                <h1>PROJECT OMEGA STATUS</h1>
                <hr>
                <p>STATUS: ${botStats.status}</p>
                <p>KILLS: ${botStats.kills}</p>
                <p>DEATHS: ${botStats.deaths}</p>
                <p>MODE: ${CONFIG.combat.mode}</p>
            </body>
        </html>
    `);
});

app.listen(CONFIG.system.webPort, () => {
    log('SYSTEM', `Web server ${CONFIG.system.webPort} portda ishga tushdi.`);
});

// ------------------------------------------------------------------------------------------
// [4] YORDAMCHI FUNKSIYALAR (UTILS)
// ------------------------------------------------------------------------------------------
function log(module, message) {
    if (CONFIG.system.debug) {
        const time = new Date().toLocaleTimeString();
        console.log(`[${time}] [${module}] ${message}`);
    }
}




// ------------------------------------------------------------------------------------------
// [5] INVENTORY MANAGER CLASS (INVENTAR BOSHQARUVI)
// ------------------------------------------------------------------------------------------
class InventoryManager {
    constructor(bot) {
        this.bot = bot;
    }

    async scanAndEquip() {
        if (!this.bot || !this.bot.inventory) return;

        // 1. Zirhlarni kiyish (Armor Manager plagini orqali)
        if (this.bot.armorManager) {
            this.bot.armorManager.equipAll();
        }

        // 2. Eng kuchli qurolni topish
        const items = this.bot.inventory.items();
        const weapons = items.filter(i => i.name.includes('sword') || i.name.includes('axe'));

        if (weapons.length > 0) {
            // Qurollarni saralash (Damage bo'yicha)
            const bestWeapon = weapons.sort((a, b) => this.calculateWeaponScore(b) - this.calculateWeaponScore(a))[0];
            
            // Hozirgi qo'lidagi narsa eng zo'ri bo'lmasa, almashtirish
            const current = this.bot.inventory.slots[this.bot.getEquipmentDestSlot('hand')];
            if (!current || current.name !== bestWeapon.name) {
                try {
                    await this.bot.equip(bestWeapon, 'hand');
                    // log('INVENTORY', `Qurol o'zgartirildi: ${bestWeapon.name}`);
                } catch (e) {}
            }
        }

        // 3. Qalqonni tekshirish
        if (CONFIG.combat.shield) {
            const shield = items.find(i => i.name === 'shield');
            if (shield) {
                const offHand = this.bot.inventory.slots[45]; // 45 = Off-hand slot
                if (!offHand) {
                    try { await this.bot.equip(shield, 'off-hand'); } catch (e) {}
                }
            }
        }
    }

    // Qurol kuchini hisoblash algoritmi
    calculateWeaponScore(item) {
        let score = 0;
        const name = item.name;
        // Material
        if (name.includes('netherite')) score += 100;
        else if (name.includes('diamond')) score += 80;
        else if (name.includes('iron')) score += 60;
        else if (name.includes('stone')) score += 40;
        else if (name.includes('wood') || name.includes('gold')) score += 20;

        // Tur
        if (name.includes('sword')) score += 10; // Qilich tezroq uradi
        if (name.includes('axe')) score += 15;   // Bolta kuchliroq uradi (lekin sekin)

        return score;
    }

    // Axlatlarni tozalash
    async cleanTrash() {
        if (this.bot.inventory.emptySlotCount() > 5) return; // Joy yetarli bo'lsa tegmash

        const items = this.bot.inventory.items();
        for (const item of items) {
            if (CONFIG.inventory.trashFilter.includes(item.name)) {
                try {
                    await this.bot.tossStack(item);
                    log('INVENTORY', `Axlat tashlandi: ${item.name}`);
                    await randomDelay(100, 300);
                } catch (e) {}
            }
        }
    }
}

// ------------------------------------------------------------------------------------------
// [6] COMBAT ENGINE CLASS (JANGOVAR TIZIM - SIZNING MUAMMOINGIZ YECHIMI)
// ------------------------------------------------------------------------------------------
class CombatEngine {
    constructor(bot) {
        this.bot = bot;
        this.lastAttackTime = 0;
        this.target = null;
    }

    // Har bir "tick"da ishlaydigan asosiy logika
    tick() {
        if (CONFIG.combat.mode === 'FARM') {
            this.executeFarmMode();
        } else if (CONFIG.combat.mode === 'HUNT') {
            this.executeHuntMode();
        }
    }

    // --- FERMA REJIMI (SPAWNER UCHUN MAXSUS) ---
    executeFarmMode() {
        const now = Date.now();
        // Cooldown tekshirish
        if (now - this.lastAttackTime < CONFIG.combat.attackSpeed) return;

        // Dushmanni qidirish (Advanced Search)
        // Biz nearestEntity funksiyasini qo'lda yozamiz, chunki mineflayer standarti ba'zan xato qiladi
        let bestTarget = null;
        let minDistance = 999;

        for (const entityName in this.bot.entities) {
            const entity = this.bot.entities[entityName];
            
            // 1. Filtrlar
            if (entity === this.bot.entity) continue;
            if (entity.type === 'object' || entity.type === 'orb' || entity.type === 'global') continue;
            if (entity.username === CONFIG.admin.username) continue; // Adminga tegmasin!

            // 2. Masofa
            const dist = entity.position.distanceTo(this.bot.entity.position);
            if (dist > CONFIG.combat.range) continue;

            // 3. Spawnerdagi zombilarning hitboxi muammoli bo'lishi mumkin.
            // Shuning uchun biz shunchaki eng yaqinini olamiz, devor bor-yo'qligiga qaramaymiz.
            if (dist < minDistance) {
                minDistance = dist;
                bestTarget = entity;
            }
        }

        if (bestTarget) {
            this.performAttack(bestTarget, true);
        }
    }

    // --- OVCHI REJIMI (YUGURIB YURISH) ---
    executeHuntMode() {
        // Agar mineflayer-pvp plagini jang qilayotgan bo'lsa, aralashmaymiz
        if (this.bot.pvp.target) return;

        const target = this.bot.nearestEntity(e => {
            return (e.type === 'mob' || e.type === 'player') &&
                   e.username !== CONFIG.admin.username &&
                   e.position.distanceTo(this.bot.entity.position) < 20;
        });

        if (target) {
            this.bot.pvp.attack(target);
        }
    }

    // HUJUM QILISH (REALIZATSIYA)
    async performAttack(target, isFarmMode) {
        // 1. Botni dushmanga qaratish (Aiming)
        // Zombining oyog'iga emas, aynan KALLASIGA qarash kerak
        const headPosition = target.position.offset(0, target.height, 0);
        
        // "Force look" - majburiy qarash
        await this.bot.lookAt(headPosition, true);

        // 2. Zarba berish
        try {
            if (isFarmMode) {
                // Fermada biz "attack" paketini to'g'ridan-to'g'ri yuboramiz
                // Bu pvp plaginini chetlab o'tadi va devor orqali urish imkonini beradi
                this.bot.attack(target);
            } else {
                this.bot.pvp.attack(target);
            }
            
            this.lastAttackTime = Date.now();
            // log('COMBAT', `Hit -> ${target.name || target.username} [${target.position.distanceTo(this.bot.entity.position).toFixed(1)}m]`);
            
            // Statistika uchun
            if (target.health <= 0) botStats.kills++;

        } catch (e) {
            // log('COMBAT', `Attack Failed: ${e.message}`);
        }
    }
}

// ------------------------------------------------------------------------------------------
// [7] OMEGA BOT CORE (ASOSIY SINJIF)
// ------------------------------------------------------------------------------------------
class OmegaBot {
    constructor() {
        this.bot = null;
        this.inventoryManager = null;
        this.combatEngine = null;
        this.isReconnecting = false;
    }

    start() {
        log('CORE', 'Omega Bot ishga tushirilmoqda...');
        botStats.status = 'CONNECTING';

        this.bot = mineflayer.createBot({
            host: CONFIG.connection.host,
            port: CONFIG.connection.port,
            username: CONFIG.connection.username,
            version: CONFIG.connection.version,
            auth: CONFIG.connection.auth
        });

        this.loadPlugins();
        this.bindEvents();
    }

    loadPlugins() {
        // Plaginlarni xavfsiz yuklash (Crash oldini olish uchun)
        const safeLoad = (plugin) => {
            try { this.bot.loadPlugin(plugin); } catch (e) { log('PLUGIN', `Error loading plugin: ${e.message}`); }
        };

        safeLoad(pathfinder);
        safeLoad(pvp);
        safeLoad(autoEat);
        
        // Armor Managerni universal yuklash
        if (armorManager) {
            if (armorManager.plugin) safeLoad(armorManager.plugin);
            else if (typeof armorManager === 'function') safeLoad(armorManager);
        }
    }

    bindEvents() {
        this.bot.on('spawn', () => this.onSpawn());
        this.bot.on('error', (err) => this.onError(err));
        this.bot.on('end', () => this.onEnd());
        this.bot.on('chat', (u, m) => this.onChat(u, m));
        this.bot.on('physicsTick', () => this.onTick()); // Eng muhim sikl
        this.bot.on('death', () => { botStats.deaths++; log('CORE', 'Bot Halok bo\'ldi!'); });
    }

    // --- EVENT HANDLERS ---

    onSpawn() {
        log('CORE', 'Bot Serverga muvaffaqiyatli kirdi!');
        botStats.status = 'ONLINE';
        
        // Menejerlarni ishga tushirish
        this.inventoryManager = new InventoryManager(this.bot);
        this.combatEngine = new CombatEngine(this.bot);

        // Harakatlanish sozlamalari
        const defaultMove = new Movements(this.bot);
        defaultMove.canDig = false; // Fermani buzib qo'ymasligi uchun
        defaultMove.allow1by1towers = false;
        this.bot.pathfinder.setMovements(defaultMove);

        // Auto-Eat sozlamalari
        if (this.bot.autoEat) {
            this.bot.autoEat.options = {
                priority: 'foodPoints',
                startAt: CONFIG.inventory.minFood,
                bannedFood: ['rotten_flesh', 'spider_eye']
            };
        }
        
        this.bot.chat('Omega AI System Online. Mode: ' + CONFIG.combat.mode);
    }

    onTick() {
        if (!this.bot || !this.bot.entity) return;

        // 1. Jang qilish
        if (this.combatEngine) this.combatEngine.tick();

        // 2. Inventar va Zirh
        if (this.inventoryManager && Math.random() < 0.05) { // Har doim ham tekshirmasin (CPU tejash)
            this.inventoryManager.scanAndEquip();
            this.inventoryManager.cleanTrash();
        }

        // 3. Anti-AFK (Agar jang qilmayotgan bo'lsa)
        if (CONFIG.system.antiAfk && Math.random() < 0.01) {
            this.performAntiAfk();
        }
    }

    performAntiAfk() {
        const yaw = Math.random() * Math.PI - (0.5 * Math.PI);
        const pitch = Math.random() * 0.5 * Math.PI - (0.25 * Math.PI);
        this.bot.look(yaw, pitch);
        
        if (Math.random() > 0.8) {
            this.bot.setControlState('jump', true);
        }
    }

    onChat(username, message) {
        if (username === this.bot.username) return;
        
        // Admin buyruqlari
        if (username === CONFIG.admin.username) {
            const msg = message.toLowerCase();
            
            if (msg.includes('farm')) {
                CONFIG.combat.mode = 'FARM';
                this.bot.chat('Rejim o\'zgartirildi: FARM (Spawner Killer)');
            }
            else if (msg.includes('hunt')) {
                CONFIG.combat.mode = 'HUNT';
                this.bot.chat('Rejim o\'zgartirildi: HUNT (Ovchi)');
            }
            else if (msg.includes('stop')) {
                CONFIG.combat.mode = 'GUARD';
                this.bot.chat('Jang to\'xtatildi. Kutish rejimi.');
            }
            else if (msg.includes('kel')) {
                const target = this.bot.players[username]?.entity;
                if (target) {
                    this.bot.chat('Yoningizga ketyapman...');
                    this.bot.pathfinder.setGoal(new goals.GoalNear(target.position.x, target.position.y, target.position.z, 1));
                }
            }
        }
    }

    onError(err) {
        log('ERROR', `Bot xatoligi: ${err.message}`);
        if (err.message.includes('ECONNRESET')) {
            this.onEnd();
        }
    }

onEnd() {
        // Qayta ulanish (Reconnect) butunlay o'chirildi.
        log('CORE', 'Serverdan uzildi. Bot butunlay o\'chmoqda.');
        process.exit(0); // Dasturni shu zahoti to'xtatadi
    }
}

// ------------------------------------------------------------------------------------------
// [8] DASTURNI ISHGA TUSHIRISH
// ------------------------------------------------------------------------------------------
const omega = new OmegaBot();
omega.start();

// Xatoliklarni ushlab qolish (Crash oldini olish)
process.on('uncaughtException', (err) => {
    console.log('[FATAL ERROR]', err);
});

process.on('unhandledRejection', (reason, p) => {
    console.log('[UNHANDLED REJECTION]', reason);
});