import {
  Client,
  GatewayIntentBits,
  Partials,
  REST,
  Routes,
  SlashCommandBuilder,
  ChannelType,
  PermissionFlagsBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ChatInputCommandInteraction,
  type ButtonInteraction,
  type ModalSubmitInteraction,
  type GuildMember,
  type TextChannel,
  type Guild,
} from "discord.js";
import { eq, and, inArray, sql, gte, gt, isNull } from "drizzle-orm";
import {
  db,
  dashboardKeysTable,
  licenseKeysTable,
  panelsTable,
  usersTable,
  guildSettingsTable,
  logsTable,
  freeTrialsTable,
  discordSessionsTable,
} from "@workspace/db";
import { logger } from "../lib/logger";
import { generateLicenseKey, generateDashboardKey, generatePanelLoaderHash } from "../lib/keys";
import { addThirtyDays, addSevenDays, TWELVE_HOURS_MS } from "../lib/time";
import { inferLoaderDomain } from "../routes/loader";
import { isValidPlan, getPlanConfig, hasReachedLicenseKeyLimit } from "../lib/plans";
import { ADMIN_KEY, markDashboardKeyUsed } from "../lib/dashboardAuth";
import {
  canCreateFreeKey,
  canCreateFreePanel,
  recordFreeKeyCreation,
  recordFreePanelCreation,
} from "../lib/freeAbuse";
import type { PlanName } from "@workspace/db";

const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
const DISCORD_CLIENT_ID = process.env.DISCORD_CLIENT_ID;

const LOGIN_COMMAND = new SlashCommandBuilder()
  .setName("login")
  .setDescription("Unlock restricted bot commands with your dashboard key")
  .addStringOption((option) =>
    option
      .setName("key")
      .setDescription("Your 32-character dashboard key")
      .setRequired(true),
  );

const CREATE_KEY_COMMAND = new SlashCommandBuilder()
  .setName("createkey")
  .setDescription("Generate a new panel/script key for a specific panel")
  .addStringOption((option) =>
    option
      .setName("panel")
      .setDescription("Panel name or ID the key belongs to")
      .setRequired(true),
  );

const PANEL_COMMAND = new SlashCommandBuilder()
  .setName("panel")
  .setDescription("Post a buyer control panel for a project")
  .addStringOption((option) =>
    option
      .setName("project_name")
      .setDescription("Name of the project shown in the panel")
      .setRequired(true),
  );

const FORCE_HWID_RESET_COMMAND = new SlashCommandBuilder()
  .setName("force-hwid-reset")
  .setDescription("Reset a user's HWID cooldown (admin only)")
  .addUserOption((option) =>
    option
      .setName("user")
      .setDescription("Discord user to reset")
      .setRequired(true),
  )
  .addStringOption((option) =>
    option
      .setName("panel")
      .setDescription("Panel name or ID")
      .setRequired(true),
  );

const FREE_COMMAND = new SlashCommandBuilder()
  .setName("free")
  .setDescription("Start a 7-day free trial for this server (admin only)");

const FREE_KEY_COMMAND = new SlashCommandBuilder()
  .setName("freekey")
  .setDescription("Post an embed where members can claim this server's one-time free key (admin only)");

const SETLOGS_COMMAND = new SlashCommandBuilder()
  .setName("setlogs")
  .setDescription("Set the log channel for this server (admin only)")
  .addChannelOption((option) =>
    option
      .setName("channel")
      .setDescription("Channel where all logs will be forwarded")
      .addChannelTypes(ChannelType.GuildText)
      .setRequired(true),
  );

const SETROLE_COMMAND = new SlashCommandBuilder()
  .setName("setrole")
  .setDescription("Set the buyer role for a panel (admin only)")
  .addStringOption((option) =>
    option
      .setName("panel")
      .setDescription("Panel name or ID")
      .setRequired(true),
  )
  .addRoleOption((option) =>
    option
      .setName("role")
      .setDescription("Role granted by the Get Role button")
      .setRequired(true),
  );

const BLACKLIST_COMMAND = new SlashCommandBuilder()
  .setName("blacklist")
  .setDescription("Blacklist a user across all panels (admin only)")
  .addUserOption((option) =>
    option
      .setName("user")
      .setDescription("Discord user to blacklist")
      .setRequired(true),
  )
  .addStringOption((option) =>
    option
      .setName("reason")
      .setDescription("Reason for the blacklist")
      .setRequired(true),
  )
  .addChannelOption((option) =>
    option
      .setName("channel")
      .setDescription("Channel where the blacklist message is posted")
      .addChannelTypes(ChannelType.GuildText)
      .setRequired(true),
  );

const WHITELIST_COMMAND = new SlashCommandBuilder()
  .setName("whitelist")
  .setDescription("Whitelist a user for a specific panel (admin only)")
  .addUserOption((option) =>
    option
      .setName("user")
      .setDescription("Discord user to whitelist")
      .setRequired(true),
  )
  .addChannelOption((option) =>
    option
      .setName("channel")
      .setDescription("Channel where the whitelist message is posted")
      .addChannelTypes(ChannelType.GuildText)
      .setRequired(true),
  )
  .addStringOption((option) =>
    option
      .setName("panel_name")
      .setDescription("Panel name or ID")
      .setRequired(true),
  );

const KEY123_COMMAND = new SlashCommandBuilder()
  .setName("123")
  .setDescription("Generate a new dashboard key and DM it to a user (owner only)")
  .addUserOption((option) =>
    option
      .setName("user")
      .setDescription("Discord user to receive the new key")
      .setRequired(true),
  )
  .addStringOption((option) =>
    option
      .setName("plan")
      .setDescription("Plan for the new key")
      .setRequired(false)
      .addChoices(
        { name: "Free", value: "free" },
        { name: "Basic", value: "basic" },
        { name: "Pro", value: "pro" },
        { name: "Premium", value: "premium" },
        { name: "Enterprise", value: "enterprise" },
      ),
  );

const OWNER_DISCORD_ID = "1491101223116603473";

const commands = [
  LOGIN_COMMAND.toJSON(),
  CREATE_KEY_COMMAND.toJSON(),
  PANEL_COMMAND.toJSON(),
  FORCE_HWID_RESET_COMMAND.toJSON(),
  FREE_COMMAND.toJSON(),
  FREE_KEY_COMMAND.toJSON(),
  SETLOGS_COMMAND.toJSON(),
  SETROLE_COMMAND.toJSON(),
  BLACKLIST_COMMAND.toJSON(),
  WHITELIST_COMMAND.toJSON(),
  KEY123_COMMAND.toJSON(),
];

export async function startDiscordBot(): Promise<void> {
  if (!DISCORD_BOT_TOKEN || !DISCORD_CLIENT_ID) {
    logger.info("Discord bot not started: missing DISCORD_BOT_TOKEN or DISCORD_CLIENT_ID");
    return;
  }

  const rest = new REST({ version: "10" }).setToken(DISCORD_BOT_TOKEN);
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.DirectMessages],
    partials: [Partials.Channel, Partials.Message],
  });

  client.on("clientReady", () => {
    logger.info({ user: client.user?.tag }, "Discord bot logged in");
    discordClientRef = client;
    startFreeTrialCleanup(client);
    startAutoLeaveCleanup(client);
  });

  client.on("guildCreate", async (guild) => {
    await db
      .insert(guildSettingsTable)
      .values({ guildId: guild.id, botJoinedAt: new Date() })
      .onConflictDoUpdate({
        target: guildSettingsTable.guildId,
        set: { botJoinedAt: new Date(), updatedAt: new Date() },
      });
    await logEvent(guild.id, "guild_join", `Bot joined ${guild.name}`, {
      guildId: guild.id,
      memberCount: guild.memberCount,
    });

    // Auto-start a free trial for every new guild. The trial is tied to the guild,
    // its owner, and (when discoverable) the inviter, so it cannot be farmed.
    await createFreeTrialForGuild(guild, client).catch((err) => {
      logger.error({ err, guildId: guild.id }, "Failed to auto-start free trial for guild");
    });
  });

  client.on("interactionCreate", async (interaction) => {
    try {
      if (interaction.isChatInputCommand()) {
        await handleCommand(interaction);
      } else if (interaction.isButton()) {
        await handleButton(interaction);
      } else if (interaction.isModalSubmit()) {
        await handleModal(interaction);
      }
    } catch (err) {
      logger.error({ err, interaction: interaction.id }, "Discord interaction error");
      const reply = interaction.isRepliable() && !interaction.replied && !interaction.deferred
        ? interaction.reply.bind(interaction)
        : null;
      if (reply) {
        await reply({ content: "An error occurred while processing your request.", ephemeral: true }).catch(() => {});
      }
    }
  });

  try {
    await rest.put(Routes.applicationCommands(DISCORD_CLIENT_ID), { body: commands });
    await client.login(DISCORD_BOT_TOKEN);
  } catch (err) {
    logger.error({ err }, "Discord bot failed to start");
  }
}

function isAdmin(interaction: ChatInputCommandInteraction): boolean {
  const member = interaction.member as GuildMember | null;
  if (!member) return false;
  const perms = member.permissions;
  return perms.has(PermissionFlagsBits.Administrator) || perms.has(PermissionFlagsBits.ManageGuild);
}

async function isGuildAuthenticated(guildId: string | null): Promise<boolean> {
  if (!guildId) return false;
  const [settings] = await db
    .select({ botJoinedAt: guildSettingsTable.botJoinedAt, lastValidLoginAt: guildSettingsTable.lastValidLoginAt })
    .from(guildSettingsTable)
    .where(eq(guildSettingsTable.guildId, guildId));
  if (!settings?.botJoinedAt) return false;
  const joinedAt = settings.botJoinedAt.getTime();
  return !!settings.lastValidLoginAt && settings.lastValidLoginAt.getTime() >= joinedAt;
}

async function handleCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  // /login is public so server admins can authenticate the bot.
  // /123 is owner-only and works in any context (DM or guild).
  if (
    interaction.commandName !== "login" &&
    interaction.commandName !== "123" &&
    interaction.commandName !== "freekey" &&
    !(await isGuildAuthenticated(interaction.guildId))
  ) {
    await interaction.reply({
      content: "❌ This server is not authenticated. Use `/login <key>` within 15 minutes after inviting the bot.",
      ephemeral: true,
    });
    return;
  }

  // Every command except /login stays admin-only (Discord Administrator / Manage Guild).
  // /123 is owner-only and bypasses the admin check.
  if (
    interaction.commandName !== "login" &&
    interaction.commandName !== "123" &&
    !isAdmin(interaction) &&
    !["createkey", "panel"].includes(interaction.commandName)
  ) {
    await interaction.reply({ content: "❌ Admin only.", ephemeral: true });
    return;
  }

  if (["createkey", "panel"].includes(interaction.commandName) && !isAdmin(interaction)) {
    const session = await getDiscordSession(interaction.user.id);
    if (!session || (session.guildId && session.guildId !== interaction.guildId)) {
      await interaction.reply({
        content: "❌ Use `/login <key>` first. Your Discord login session is missing or expired.",
        ephemeral: true,
      });
      return;
    }
  }
  if (interaction.commandName === "freekey" && !isAdmin(interaction)) {
    await interaction.reply({ content: "❌ Admin only.", ephemeral: true });
    return;
  }
  switch (interaction.commandName) {
    case "login":
      await handleLogin(interaction);
      break;
    case "createkey":
      await handleCreateKey(interaction);
      break;
    case "panel":
      await handlePanel(interaction);
      break;
    case "force-hwid-reset":
      await handleForceHwidReset(interaction);
      break;
    case "free":
      await handleFree(interaction);
      break;
    case "freekey":
      await handleFreeKeyCommand(interaction);
      break;
    case "setlogs":
      await handleSetLogs(interaction);
      break;
    case "setrole":
      await handleSetRole(interaction);
      break;
    case "blacklist":
      await handleBlacklist(interaction);
      break;
    case "whitelist":
      await handleWhitelist(interaction);
      break;
    case "123":
      await handleKey123(interaction);
      break;
    default:
      await interaction.reply({ content: "Unknown command.", ephemeral: true });
  }
}

async function handleLogin(interaction: ChatInputCommandInteraction): Promise<void> {
  const key = interaction.options.getString("key", true).trim();
  const guildId = interaction.guildId;

  // Admin key unlocks admin commands in this guild.
  if (key === ADMIN_KEY) {
    if (guildId) {
      await db
        .insert(guildSettingsTable)
        .values({ guildId, lastValidLoginAt: new Date(), dashboardKeyId: null })
        .onConflictDoUpdate({
          target: guildSettingsTable.guildId,
          set: { lastValidLoginAt: new Date(), dashboardKeyId: null, updatedAt: new Date() },
        });
    }
    await interaction.reply({
      content: "✅ Admin key accepted. Admin commands are now unlocked for you.",
      ephemeral: true,
    });
    return;
  }

  const [keyRow] = await db
    .select()
    .from(dashboardKeysTable)
    .where(eq(dashboardKeysTable.key, key));

  if (!keyRow || keyRow.status !== "active" || new Date() > keyRow.expiresAt) {
    await interaction.reply({ content: "❌ Invalid or expired dashboard key.", ephemeral: true });
    return;
  }

  if (guildId && keyRow.plan === "free" && keyRow.usedByGuildId && keyRow.usedByGuildId !== guildId) {
    await interaction.reply({
      content: "❌ This free key is already bound to another server.",
      ephemeral: true,
    });
    return;
  }

  await markDashboardKeyUsed(keyRow.id, guildId);
  await upsertDiscordSession(interaction.user.id, keyRow.id, guildId);

  if (guildId) {
    await db
      .insert(guildSettingsTable)
      .values({ guildId, lastValidLoginAt: new Date(), dashboardKeyId: keyRow.id })
      .onConflictDoUpdate({
        target: guildSettingsTable.guildId,
        set: { lastValidLoginAt: new Date(), dashboardKeyId: keyRow.id, updatedAt: new Date() },
      });
  }

  const plan = getPlanConfig(keyRow.plan as PlanName);
  const used = await countLicenseKeysForDashboardKey(keyRow.id);
  const limitText = plan.maxLicenseKeys < 0 ? "unlimited" : `${plan.maxLicenseKeys}`;

  await interaction.reply({
    content:
      `✅ Login successful. Plan: **${plan.label}**\n` +
      `You can create license keys with \`/createkey\`: **${used} / ${limitText}** used.`,
    ephemeral: true,
  });
}

async function handleCreateKey(interaction: ChatInputCommandInteraction): Promise<void> {
  const discordUserId = interaction.user.id;
  const guildId = interaction.guildId ?? "dm";

  // If the user is logged in via /login, we use their plan to determine how many
  // license keys they can create. Admins that used the admin key get unlimited keys.
  let dashboardKeyId: number | null = null;
  let allowed = false;
  let plan = getPlanConfig("free");
  let used = 0;
  let freeTrial: typeof freeTrialsTable.$inferSelect | null = null;

  if (isAdmin(interaction)) {
    allowed = true;
  } else {
    const session = await getDiscordSession(discordUserId);
    if (session) {
      const [keyRow] = await db
        .select()
        .from(dashboardKeysTable)
        .where(eq(dashboardKeysTable.id, session.dashboardKeyId));
      if (keyRow && keyRow.status === "active" && new Date() <= keyRow.expiresAt) {
        dashboardKeyId = keyRow.id;
        plan = getPlanConfig(keyRow.plan as PlanName);
        used = await countLicenseKeysForDashboardKey(keyRow.id);
        freeTrial =
          plan.name === "free"
            ? (await db
                .select()
                .from(freeTrialsTable)
                .where(eq(freeTrialsTable.dashboardKeyId, keyRow.id))
                .then((rows) => rows[0] ?? null))
            : null;
        const freeCheck = freeTrial ? canCreateFreeKey(freeTrial) : { ok: true as const };
        allowed = freeCheck.ok && !hasReachedLicenseKeyLimit(plan.name, used);
        if (!freeCheck.ok) {
          await interaction.reply({ content: `❌ ${freeCheck.reason}.`, ephemeral: true });
          return;
        }
      }
    }
  }

  if (!allowed) {
    await interaction.reply({
      content:
        "❌ You cannot create keys.\n" +
        "- Admins: use the admin key with `/login` or have server permissions.\n" +
        "- Buyers: use `/login <your dashboard key>` first. Your plan limits how many keys you can create.",
      ephemeral: true,
    });
    return;
  }

  const panelInput = interaction.options.getString("panel", true).trim();

  const numericId = Number(panelInput);
  const panel = isNaN(numericId)
    ? await db.select().from(panelsTable).where(eq(panelsTable.name, panelInput)).then((rows) => rows[0])
    : await db.select().from(panelsTable).where(eq(panelsTable.id, numericId)).then((rows) => rows[0]);

  if (!panel) {
    await interaction.reply({
      content: "❌ Panel not found. Provide the panel name or numeric ID.",
      ephemeral: true,
    });
    return;
  }

  if (freeTrial && panel.guildId && panel.guildId !== interaction.guildId) {
    await interaction.reply({
      content: "❌ This panel belongs to another server. Free-plan keys can only be created for panels in this server.",
      ephemeral: true,
    });
    return;
  }

  const expiresAt = freeTrial
    ? new Date(Math.min(freeTrial.expiresAt.getTime(), addThirtyDays().getTime()))
    : addThirtyDays();
  const [key] = await db
    .insert(licenseKeysTable)
    .values({
      key: generateLicenseKey(),
      panelId: panel.id,
      dashboardKeyId,
      status: "active",
      expiresAt,
      createdBy: `discord:${discordUserId}@guild:${guildId}`,
    })
    .returning();

  await logEvent(interaction.guildId, "key_created", `License key created for panel ${panel.name}`, {
    panelId: panel.id,
    keyId: key.id,
    createdBy: discordUserId,
    dashboardKeyId,
  });

  if (freeTrial) {
    await recordFreeKeyCreation(freeTrial.guildId, "discord", `discord:${discordUserId}`);
  }

  const newTotal = used + 1;
  const limitText = plan.maxLicenseKeys < 0 ? "unlimited" : `${plan.maxLicenseKeys}`;

  await interaction.reply({
    content:
      `✅ Panel/script key created: \`${key.key}\`\n` +
      `Panel: ${panel.name}\n` +
      `Expires: <t:${Math.floor(expiresAt.getTime() / 1000)}:f>\n` +
      `Keys used: **${newTotal} / ${limitText}**`,
    ephemeral: true,
  });
}

async function handlePanel(interaction: ChatInputCommandInteraction): Promise<void> {
  const projectName = interaction.options.getString("project_name", true).trim();
  const guildId = interaction.guildId;
  if (!guildId) {
    await interaction.reply({ content: "❌ Panels can only be created in servers.", ephemeral: true });
    return;
  }

  const guild = interaction.guild;
  if (!guild) {
    await interaction.reply({ content: "❌ Could not resolve guild.", ephemeral: true });
    return;
  }

  const admin = isAdmin(interaction);
  let freeTrial: typeof freeTrialsTable.$inferSelect | null = null;
  if (!admin) {
    const session = await getDiscordSession(interaction.user.id);
    if (!session) {
      await interaction.reply({ content: "❌ Use `/login <key>` first.", ephemeral: true });
      return;
    }
    const [keyRow] = await db
      .select()
      .from(dashboardKeysTable)
      .where(eq(dashboardKeysTable.id, session.dashboardKeyId));
    if (!keyRow || keyRow.status !== "active" || keyRow.expiresAt <= new Date()) {
      await interaction.reply({ content: "❌ Your dashboard key is inactive or expired.", ephemeral: true });
      return;
    }
    if (keyRow.plan === "free") {
      freeTrial =
        (await db
          .select()
          .from(freeTrialsTable)
          .where(eq(freeTrialsTable.dashboardKeyId, keyRow.id))
          .then((rows) => rows[0] ?? null));
      if (!freeTrial) {
        await interaction.reply({ content: "❌ Free trial record not found.", ephemeral: true });
        return;
      }
    }
  }

  // Find or create panel by name.
  let [panel] = await db.select().from(panelsTable).where(eq(panelsTable.name, projectName));
  let createdNewPanel = false;
  if (!panel) {
    if (freeTrial) {
      const check = canCreateFreePanel(freeTrial);
      if (!check.ok) {
        await interaction.reply({ content: `❌ ${check.reason}.`, ephemeral: true });
        return;
      }
    }
    const [created] = await db
      .insert(panelsTable)
      .values({ name: projectName, guildId, status: "active", loaderHash: generatePanelLoaderHash() })
      .returning();
    panel = created;
    createdNewPanel = true;
  }

  if (panel.guildId && panel.guildId !== guildId) {
    await interaction.reply({
      content: "❌ A panel with that name already belongs to another server. Choose a different project name.",
      ephemeral: true,
    });
    return;
  }

  if (freeTrial && createdNewPanel) {
    await recordFreePanelCreation(freeTrial.guildId, "discord", `discord:${interaction.user.id}`);
  }

  await interaction.deferReply({ ephemeral: true });

  const embed = new EmbedBuilder()
    .setTitle(projectName)
    .setDescription(
      `This control panel is for the project: **${projectName}**\nIf you're a buyer, click on the buttons below to redeem your key, get the script or get your role`,
    )
    .setFooter({ text: `Sent by ${interaction.client.user?.tag ?? "LuarGuard"}` })
    .setColor(0x2b2d31);

  const rows = [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`redeem:${panel.id}`)
        .setLabel("🔑 Redeem Key")
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`script:${panel.id}`)
        .setLabel("📜 Get Script")
        .setStyle(ButtonStyle.Primary),
    ),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`role:${panel.id}`)
        .setLabel("👤 Get Role")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`hwid:${panel.id}`)
        .setLabel("⚙️ Reset HWID")
        .setStyle(ButtonStyle.Secondary),
    ),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`stats:${panel.id}`)
        .setLabel("📊 Get Stats")
        .setStyle(ButtonStyle.Secondary),
    ),
  ];

  const channel = interaction.channel as TextChannel | null;
  if (!channel) {
    await interaction.editReply({ content: "❌ Could not resolve channel." });
    return;
  }

  const message = await channel.send({ embeds: [embed], components: rows });

  await db
    .update(panelsTable)
    .set({
      discordMessageId: message.id,
      discordChannelId: channel.id,
      guildId,
      updatedAt: new Date(),
    })
    .where(eq(panelsTable.id, panel.id));

  await logEvent(guildId, "panel_posted", `Panel posted for ${projectName}`, {
    panelId: panel.id,
    channelId: channel.id,
    messageId: message.id,
  });

  await interaction.editReply({
    content: `✅ Panel for **${projectName}** posted in ${channel}.`,
  });
}

async function handleForceHwidReset(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!isAdmin(interaction)) {
    await interaction.reply({ content: "❌ Admin only.", ephemeral: true });
    return;
  }

  const targetUser = interaction.options.getUser("user", true);
  const panelInput = interaction.options.getString("panel", true).trim();
  const guildId = interaction.guildId;

  const panel = await findPanel(panelInput);
  if (!panel) {
    await interaction.reply({ content: "❌ Panel not found.", ephemeral: true });
    return;
  }

  const [user] = await db
    .select()
    .from(usersTable)
    .where(and(eq(usersTable.discordUserId, targetUser.id), eq(usersTable.panelId, panel.id)));

  if (!user) {
    await interaction.reply({
      content: "❌ User is not whitelisted for this panel.",
      ephemeral: true,
    });
    return;
  }

  const [updated] = await db
    .update(usersTable)
    .set({ hwid: null, lastHwidResetAt: null, updatedAt: new Date() })
    .where(eq(usersTable.id, user.id))
    .returning();

  await logEvent(guildId, "hwid_reset_forced", `HWID force-reset for ${targetUser.tag} on panel ${panel.name}`, {
    panelId: panel.id,
    targetUserId: targetUser.id,
    adminUserId: interaction.user.id,
  });

  await interaction.reply({
    content: `✅ HWID reset for ${targetUser} on panel **${panel.name}**.`,
    ephemeral: true,
  });
}

const FREE_TRIAL_KEYS_MAX = 75;
const FREE_TRIAL_PANELS_MAX = 2;
const FREE_TRIAL_DAYS = 7;
const FREE_TRIAL_MIN_MEMBERS = 5;
const FREE_TRIAL_MIN_GUILD_AGE_HOURS = 24;
const FREE_TRIAL_COOLDOWN_DAYS = 30;

async function isEligibleForFreeTrial(guild: Guild, client: Client): Promise<{ eligible: false; reason: string } | { eligible: true; inviterId: string | null }> {
  const guildId = guild.id;
  const ownerId = guild.ownerId;

  // Block very young or tiny servers (anti-farm).
  const guildAgeHours = guild.createdAt ? (Date.now() - guild.createdAt.getTime()) / (60 * 60 * 1000) : Infinity;
  if (guildAgeHours < FREE_TRIAL_MIN_GUILD_AGE_HOURS) {
    return { eligible: false, reason: `Server must be at least ${FREE_TRIAL_MIN_GUILD_AGE_HOURS} hours old` };
  }
  if (guild.memberCount < FREE_TRIAL_MIN_MEMBERS) {
    return { eligible: false, reason: `Server must have at least ${FREE_TRIAL_MIN_MEMBERS} members` };
  }

  const existingGuild = await db
    .select()
    .from(freeTrialsTable)
    .where(eq(freeTrialsTable.guildId, guildId))
    .then((rows) => rows[0]);
  if (existingGuild) {
    return { eligible: false, reason: "Free trial already exists for this server" };
  }

  const cooldownCutoff = new Date(Date.now() - FREE_TRIAL_COOLDOWN_DAYS * 24 * 60 * 60 * 1000);

  if (ownerId) {
    const existingOwner = await db
      .select()
      .from(freeTrialsTable)
      .where(and(eq(freeTrialsTable.guildOwnerId, ownerId), gte(freeTrialsTable.createdAt, cooldownCutoff)))
      .then((rows) => rows[0]);
    if (existingOwner) {
      return { eligible: false, reason: "Guild owner already had a free trial in the last 30 days" };
    }
  }

  let inviterId: string | null = null;
  try {
    const auditLogs = await guild.fetchAuditLogs({ type: 28, limit: 5 }); // 28 = BOT_ADD
    const entry = auditLogs.entries.find((e) => e.targetId === client.user?.id);
    if (entry?.executorId) {
      inviterId = entry.executorId;
    }
  } catch (err) {
    logger.warn({ err, guildId }, "Could not fetch audit log for free trial inviter");
  }

  if (inviterId) {
    const existingInviter = await db
      .select()
      .from(freeTrialsTable)
      .where(and(eq(freeTrialsTable.inviterId, inviterId), gte(freeTrialsTable.createdAt, cooldownCutoff)))
      .then((rows) => rows[0]);
    if (existingInviter) {
      return { eligible: false, reason: "Inviter already had a free trial in the last 30 days" };
    }
  }

  return { eligible: true, inviterId };
}

async function createFreeTrialForGuild(guild: Guild, client: Client): Promise<void> {
  const guildId = guild.id;
  const ownerId = guild.ownerId;

  const eligibility = await isEligibleForFreeTrial(guild, client);
  if (!eligibility.eligible) {
    logger.info({ guildId, reason: eligibility.reason }, "Free trial eligibility check failed");
    await logEvent(guildId, "free_trial_skipped", `Free trial skipped: ${eligibility.reason}`, {
      ownerId,
      memberCount: guild.memberCount,
    });
    return;
  }

  const inviterId = eligibility.inviterId;
  const loginKey = generateDashboardKey().toUpperCase();
  const expiresAt = new Date(Date.now() + FREE_TRIAL_DAYS * 24 * 60 * 60 * 1000);

  const [dashboardKey] = await db
    .insert(dashboardKeysTable)
    .values({
      key: loginKey,
      role: "buyer",
      plan: "free",
      status: "active",
      expiresAt,
      createdBy: `free-trial:${guildId}`,
    })
    .returning();

  await db.insert(freeTrialsTable).values({
    guildId,
    loginKey,
    dashboardKeyId: dashboardKey.id,
    keysUsed: 0,
    keysMax: FREE_TRIAL_KEYS_MAX,
    panelsUsed: 0,
    panelsMax: FREE_TRIAL_PANELS_MAX,
    guildOwnerId: ownerId,
    inviterId,
    expiresAt,
  });

  await logEvent(guildId, "free_trial_started", `Free trial auto-started for guild`, {
    loginKey,
    expiresAt: expiresAt.toISOString(),
    ownerId,
    inviterId,
  });
}

async function handleFree(interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (!guildId) {
    await interaction.reply({ content: "❌ /free only works in servers.", ephemeral: true });
    return;
  }

  const existing = await db
    .select()
    .from(freeTrialsTable)
    .where(eq(freeTrialsTable.guildId, guildId))
    .then((rows) => rows[0]);

  if (!existing) {
    await interaction.reply({
      content: "❌ This server does not have an active free trial.",
      ephemeral: true,
    });
    return;
  }

  await interaction.reply({
    content:
      `✅ Free trial active for this server.\n` +
      `Use \`/freekey\` to post the one-time Free key button. The key is not displayed in chat.\n` +
      `Keys: **${existing.keysUsed} / ${existing.keysMax}**\n` +
      `Panels: **${existing.panelsUsed} / ${existing.panelsMax}**\n` +
      `Expires: <t:${Math.floor(existing.expiresAt.getTime() / 1000)}:f>\n` +
      `After expiry the bot will leave this server.`,
    ephemeral: true,
  });
}

async function handleFreeKeyCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (!guildId) {
    await interaction.reply({ content: "❌ /freekey only works in servers.", ephemeral: true });
    return;
  }

  const [trial] = await db
    .select()
    .from(freeTrialsTable)
    .where(eq(freeTrialsTable.guildId, guildId));

  if (!trial || trial.status !== "active" || trial.expiresAt <= new Date()) {
    await interaction.reply({
      content: "❌ This server does not have an active free trial. The trial starts when the bot joins an eligible server.",
      ephemeral: true,
    });
    return;
  }

  const embed = new EmbedBuilder()
    .setTitle("LuarGuard Free Plan")
    .setDescription(
      "Click the button below to claim this server's free dashboard key.\n\n" +
      "**Free plan includes:**\n" +
      "• 75 license keys\n" +
      "• 2 panels\n" +
      "• 7 days of access\n\n" +
      "The key can only be claimed once in this server.",
    )
    .setColor(0x2b2d31)
    .setFooter({ text: `Expires ${trial.expiresAt.toISOString().slice(0, 10)}` });

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("free_key")
      .setLabel("Free key")
      .setStyle(ButtonStyle.Success),
  );

  const channel = interaction.channel;
  if (!channel || !channel.isSendable()) {
    await interaction.reply({ content: "❌ I cannot send messages in this channel.", ephemeral: true });
    return;
  }

  await channel.send({ embeds: [embed], components: [row] });
  await interaction.reply({ content: "✅ Free key embed posted.", ephemeral: true });
}

async function handleFreeKeyButton(interaction: ButtonInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (!guildId) {
    await interaction.reply({ content: "❌ This button only works inside a server.", ephemeral: true });
    return;
  }

  const [trial] = await db
    .select()
    .from(freeTrialsTable)
    .where(eq(freeTrialsTable.guildId, guildId));

  if (!trial || trial.status !== "active" || trial.expiresAt <= new Date()) {
    await interaction.reply({ content: "❌ This server's free trial is no longer active.", ephemeral: true });
    return;
  }

  if (trial.claimedByUserId) {
    await interaction.reply({
      content: "❌ This server's free key has already been claimed. A free key can only be used once per server.",
      ephemeral: true,
    });
    return;
  }

  // The WHERE clause makes the claim atomic: two simultaneous button clicks
  // cannot both receive the same server's one-time free key.
  const [claimed] = await db
    .update(freeTrialsTable)
    .set({
      claimedByUserId: interaction.user.id,
      claimedAt: new Date(),
    })
    .where(
      and(
        eq(freeTrialsTable.guildId, guildId),
        isNull(freeTrialsTable.claimedByUserId),
        eq(freeTrialsTable.status, "active"),
        gt(freeTrialsTable.expiresAt, new Date()),
      ),
    )
    .returning();

  if (!claimed) {
    await interaction.reply({
      content: "❌ This server's free key was just claimed by someone else.",
      ephemeral: true,
    });
    return;
  }

  await markDashboardKeyUsed(claimed.dashboardKeyId!, guildId);
  await logEvent(guildId, "free_key_claimed", `Free dashboard key claimed by ${interaction.user.tag}`, {
    dashboardKeyId: claimed.dashboardKeyId,
    claimedByUserId: interaction.user.id,
  });

  await interaction.reply({
    content:
      "✅ **Free key claimed!**\n\n" +
      `Dashboard/login key: \`${claimed.loginKey}\`\n\n` +
      "Use this key on the Dashboard or with `/login <key>`. " +
      "It is limited to 75 license keys, 2 panels, and expires with this server's 7-day free plan.",
    ephemeral: true,
  });
}

async function handleSetLogs(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!isAdmin(interaction)) {
    await interaction.reply({ content: "❌ Admin only.", ephemeral: true });
    return;
  }

  const guildId = interaction.guildId;
  if (!guildId) {
    await interaction.reply({ content: "❌ /setlogs only works in servers.", ephemeral: true });
    return;
  }

  const channel = interaction.options.getChannel("channel", true) as TextChannel;

  await db
    .insert(guildSettingsTable)
    .values({ guildId, logWebhookUrl: channel.id })
    .onConflictDoUpdate({
      target: guildSettingsTable.guildId,
      set: { logWebhookUrl: channel.id, updatedAt: new Date() },
    });

  await logEvent(guildId, "log_channel_set", `Log channel set to #${channel.name}`, {
    channelId: channel.id,
  });

  await interaction.reply({
    content: `✅ Log channel set to ${channel}. All future logs will be forwarded there.`,
    ephemeral: true,
  });
}

async function handleSetRole(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!isAdmin(interaction)) {
    await interaction.reply({ content: "❌ Admin only.", ephemeral: true });
    return;
  }

  const panelInput = interaction.options.getString("panel", true).trim();
  const role = interaction.options.getRole("role", true);

  const panel = await findPanel(panelInput);
  if (!panel) {
    await interaction.reply({ content: "❌ Panel not found.", ephemeral: true });
    return;
  }

  await db
    .update(panelsTable)
    .set({ buyerRoleId: role.id, updatedAt: new Date() })
    .where(eq(panelsTable.id, panel.id));

  await logEvent(interaction.guildId, "buyer_role_set", `Buyer role set for panel ${panel.name}`, {
    panelId: panel.id,
    roleId: role.id,
  });

  await interaction.reply({
    content: `✅ Buyer role for **${panel.name}** set to <@&${role.id}>.`,
    ephemeral: true,
  });
}

async function handleBlacklist(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!isAdmin(interaction)) {
    await interaction.reply({ content: "❌ Admin only.", ephemeral: true });
    return;
  }

  const targetUser = interaction.options.getUser("user", true);
  const reason = interaction.options.getString("reason", true).trim();
  const channel = interaction.options.getChannel("channel", true) as TextChannel;
  const guildId = interaction.guildId;

  const affected = await db
    .update(usersTable)
    .set({
      status: "blacklisted",
      blacklistedReason: reason,
      updatedAt: new Date(),
    })
    .where(eq(usersTable.discordUserId, targetUser.id))
    .returning();

  await logEvent(guildId, "user_blacklisted", `User ${targetUser.tag} blacklisted: ${reason}`, {
    targetUserId: targetUser.id,
    reason,
    affectedPanels: affected.map((u) => u.panelId),
  });

  await channel.send({
    content: `<@${targetUser.id}> You have been blacklisted! :no_entry:\nTo find out why, go to <#${channel.id}> and click on **Stats** button`,
  });

  await interaction.reply({
    content: `✅ <@${targetUser.id}> blacklisted across **${affected.length}** panel(s).`,
    ephemeral: true,
  });
}

async function handleWhitelist(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!isAdmin(interaction)) {
    await interaction.reply({ content: "❌ Admin only.", ephemeral: true });
    return;
  }

  const targetUser = interaction.options.getUser("user", true);
  const channel = interaction.options.getChannel("channel", true) as TextChannel;
  const panelInput = interaction.options.getString("panel_name", true).trim();
  const guildId = interaction.guildId;
  const adminUserId = interaction.user.id;

  const panel = await findPanel(panelInput);
  if (!panel) {
    await interaction.reply({ content: "❌ Panel not found.", ephemeral: true });
    return;
  }

  const expiresAt = addThirtyDays();

  // Every whitelisted user gets a personal license key so the loader can authenticate them.
  // They do not need to redeem it manually; it's already bound to their Discord account.
  const [licenseKey] = await db
    .insert(licenseKeysTable)
    .values({
      key: generateLicenseKey(),
      panelId: panel.id,
      dashboardKeyId: null,
      status: "active",
      expiresAt,
      createdBy: `discord:whitelist:${adminUserId}@guild:${guildId}`,
    })
    .returning();

  const existing = await db
    .select()
    .from(usersTable)
    .where(and(eq(usersTable.discordUserId, targetUser.id), eq(usersTable.panelId, panel.id)))
    .then((rows) => rows[0]);

  if (existing && existing.status === "blacklisted") {
    await db
      .update(usersTable)
      .set({
        status: "active",
        blacklistedReason: null,
        licenseKeyId: licenseKey.id,
        expiresAt,
        updatedAt: new Date(),
      })
      .where(eq(usersTable.id, existing.id));
  } else if (existing) {
    await db
      .update(usersTable)
      .set({
        licenseKeyId: licenseKey.id,
        status: "active",
        expiresAt,
        updatedAt: new Date(),
      })
      .where(eq(usersTable.id, existing.id));
  } else {
    await db.insert(usersTable).values({
      discordUserId: targetUser.id,
      guildId: guildId ?? undefined,
      panelId: panel.id,
      licenseKeyId: licenseKey.id,
      status: "active",
      expiresAt,
    });
  }

  await logEvent(guildId, "user_whitelisted", `User ${targetUser.tag} whitelisted for panel ${panel.name} with key ${licenseKey.key}`, {
    panelId: panel.id,
    targetUserId: targetUser.id,
    licenseKeyId: licenseKey.id,
  });

  await channel.send({
    content:
      `<@${targetUser.id}> You have been whitelisted!\n` +
      `You can access the script via this message --> <#${channel.id}>`,
  });

  await interaction.reply({
    content: `✅ <@${targetUser.id}> whitelisted for panel **${panel.name}**.`,
    ephemeral: true,
  });
}

async function handleKey123(interaction: ChatInputCommandInteraction): Promise<void> {
  if (interaction.user.id !== OWNER_DISCORD_ID) {
    await interaction.reply({ content: "❌ You cannot use this command.", ephemeral: true });
    return;
  }

  const targetUser = interaction.options.getUser("user", true);
  const planInput = interaction.options.getString("plan") ?? undefined;
  const plan = planInput && isValidPlan(planInput) ? (planInput as PlanName) : "pro";
  const expiresAt = addThirtyDays();

  const key = generateDashboardKey();
  const [dashboardKey] = await db
    .insert(dashboardKeysTable)
    .values({
      key,
      role: "buyer",
      plan,
      status: "active",
      expiresAt,
      createdBy: `discord:/123:${interaction.user.id}`,
    })
    .returning();

  try {
    // Re-fetch the user to ensure we have a non-partial user object, then send the DM.
    const fetchedUser = await interaction.client.users.fetch(targetUser.id, { force: true });
    await fetchedUser.send(`Update Done ! Here is youre new key : ${key} we apologize for the wait.`);
  } catch (err) {
    logger.error({ err, targetUserId: targetUser.id }, "Failed to send DM for /123");
    await interaction.reply({
      content:
        "❌ Key was generated but the DM could not be sent. Common causes: the user has disabled DMs, the bot does not share a server with the user, or the bot is blocked.",
      ephemeral: true,
    });
    return;
  }

  await logEvent(interaction.guildId, "key123_generated", `Dashboard key generated by /123 for ${targetUser.tag}`, {
    dashboardKeyId: dashboardKey.id,
    targetUserId: targetUser.id,
    plan,
  });

  await interaction.reply({
    content: `✅ New dashboard key for ${targetUser}: \`${key}\` (plan: ${plan})\nA DM has been sent to the user.`,
    ephemeral: true,
  });
}

async function handleButton(interaction: ButtonInteraction): Promise<void> {
  if (interaction.customId === "free_key") {
    await handleFreeKeyButton(interaction);
    return;
  }

  const [action, panelIdStr] = interaction.customId.split(":");
  const panelId = Number(panelIdStr);
  if (isNaN(panelId)) {
    await interaction.reply({ content: "❌ Invalid button.", ephemeral: true });
    return;
  }

  const [panel] = await db.select().from(panelsTable).where(eq(panelsTable.id, panelId));
  if (!panel) {
    await interaction.reply({ content: "❌ Panel not found.", ephemeral: true });
    return;
  }

  switch (action) {
    case "redeem":
      await showRedeemModal(interaction, panelId);
      break;
    case "script":
      await handleGetScript(interaction, panel);
      break;
    case "role":
      await handleGetRole(interaction, panel);
      break;
    case "hwid":
      await handleResetHwid(interaction, panel);
      break;
    case "stats":
      await handleGetStats(interaction, panel);
      break;
    default:
      await interaction.reply({ content: "❌ Unknown button.", ephemeral: true });
  }
}

async function showRedeemModal(interaction: ButtonInteraction, panelId: number): Promise<void> {
  const modal = new ModalBuilder()
    .setCustomId(`redeem_modal:${panelId}`)
    .setTitle("Redeem your key");

  const input = new TextInputBuilder()
    .setCustomId("redeem_key_input")
    .setLabel("Enter your license key")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setPlaceholder("LUAR-XXXXXX-XXXXXX-XXXXXX-XXXXXX")
    .setMaxLength(64);

  modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
  await interaction.showModal(modal);
}

async function handleModal(interaction: ModalSubmitInteraction): Promise<void> {
  if (!interaction.customId.startsWith("redeem_modal:")) return;

  const panelId = Number(interaction.customId.split(":")[1]);
  if (isNaN(panelId)) {
    await interaction.reply({ content: "❌ Invalid modal.", ephemeral: true });
    return;
  }

  const keyInput = interaction.fields.getTextInputValue("redeem_key_input").trim();

  const [panel] = await db.select().from(panelsTable).where(eq(panelsTable.id, panelId));
  if (!panel) {
    await interaction.reply({ content: "❌ Panel not found.", ephemeral: true });
    return;
  }

  const [licenseKey] = await db
    .select()
    .from(licenseKeysTable)
    .where(and(eq(licenseKeysTable.key, keyInput), eq(licenseKeysTable.panelId, panelId)));

  if (!licenseKey) {
    await interaction.reply({ content: "❌ Invalid key for this panel.", ephemeral: true });
    return;
  }

  if (licenseKey.status === "revoked" || licenseKey.status === "expired") {
    await interaction.reply({ content: "❌ Key is revoked or expired.", ephemeral: true });
    return;
  }

  if (licenseKey.expiresAt < new Date()) {
    await db
      .update(licenseKeysTable)
      .set({ status: "expired" })
      .where(eq(licenseKeysTable.id, licenseKey.id));
    await interaction.reply({ content: "❌ Key has expired.", ephemeral: true });
    return;
  }

  const discordUserId = interaction.user.id;
  const guildId = interaction.guildId;

  const existing = await db
    .select()
    .from(usersTable)
    .where(and(eq(usersTable.discordUserId, discordUserId), eq(usersTable.panelId, panelId)))
    .then((rows) => rows[0]);

  if (existing) {
    if (existing.status === "blacklisted") {
      await interaction.reply({ content: "❌ You are blacklisted.", ephemeral: true });
      return;
    }
    await db
      .update(usersTable)
      .set({
        licenseKeyId: licenseKey.id,
        status: "active",
        expiresAt: licenseKey.expiresAt,
        updatedAt: new Date(),
      })
      .where(eq(usersTable.id, existing.id));
  } else {
    await db.insert(usersTable).values({
      discordUserId,
      guildId: guildId ?? undefined,
      panelId,
      licenseKeyId: licenseKey.id,
      status: "active",
      expiresAt: licenseKey.expiresAt,
    });
  }

  await db
    .update(licenseKeysTable)
    .set({ redeemedBy: discordUserId, redeemedAt: new Date() })
    .where(eq(licenseKeysTable.id, licenseKey.id));

  await logEvent(guildId, "key_redeemed", `Key redeemed by ${interaction.user.tag} for panel ${panel.name}`, {
    panelId,
    licenseKeyId: licenseKey.id,
    discordUserId,
  });

  await interaction.reply({
    content: `✅ Key redeemed for **${panel.name}**. You can now use "Get Script", "Get Role" and "Reset HWID".`,
    ephemeral: true,
  });
}

async function handleGetScript(interaction: ButtonInteraction, panel: typeof panelsTable.$inferSelect): Promise<void> {
  const user = await getPanelUser(interaction.user.id, panel.id);
  if (!user || user.status !== "active" || user.expiresAt < new Date()) {
    await interaction.reply({ content: "❌ You don't have an active key for this panel.", ephemeral: true });
    return;
  }

  if (!panel.loaderHash) {
    await interaction.reply({
      content: "❌ This panel has no loader hash. Please recreate the panel with `/panel`.",
      ephemeral: true,
    });
    return;
  }

  let keyText = "{KEY}";
  if (user.licenseKeyId) {
    const [licenseKey] = await db
      .select()
      .from(licenseKeysTable)
      .where(eq(licenseKeysTable.id, user.licenseKeyId));
    if (licenseKey) {
      keyText = licenseKey.key;
    }
  }

  const domain = inferLoaderDomain();
  const loaderUrl = `${domain}/files/v4/loaders/${panel.loaderHash}.lua`;

  await interaction.reply({
    content:
      `📜 **${panel.name}** loader script\n\n` +
      `Paste this into your executor:\n\n` +
      `\`\`\`lua\nscript_key="${keyText}"loadstring(game:HttpGet("${loaderUrl}"))()\n\`\`\`\n\n` +
      (keyText === "{KEY}" ? "You have no personal key assigned — replace `{KEY}` with a valid license key.\n" : "") +
      `Loader URL: ${loaderUrl}`,
    ephemeral: true,
  });
}

async function handleGetRole(interaction: ButtonInteraction, panel: typeof panelsTable.$inferSelect): Promise<void> {
  const user = await getPanelUser(interaction.user.id, panel.id);
  if (!user || user.status !== "active" || user.expiresAt < new Date()) {
    await interaction.reply({ content: "❌ You don't have an active key for this panel.", ephemeral: true });
    return;
  }

  const roleId = panel.buyerRoleId;
  if (!roleId) {
    await interaction.reply({
      content: "❌ No buyer role configured for this panel. Ask an admin to use `/setrole`.",
      ephemeral: true,
    });
    return;
  }

  const member = interaction.member as GuildMember | null;
  if (!member) {
    await interaction.reply({ content: "❌ Could not resolve member.", ephemeral: true });
    return;
  }

  try {
    await member.roles.add(roleId);
  } catch {
    await interaction.reply({ content: "❌ Could not assign role. Check bot permissions.", ephemeral: true });
    return;
  }

  await interaction.reply({ content: `✅ Role <@&${roleId}> assigned.`, ephemeral: true });
}

async function handleResetHwid(interaction: ButtonInteraction, panel: typeof panelsTable.$inferSelect): Promise<void> {
  const user = await getPanelUser(interaction.user.id, panel.id);
  if (!user || user.status !== "active" || user.expiresAt < new Date()) {
    await interaction.reply({ content: "❌ You don't have an active key for this panel.", ephemeral: true });
    return;
  }

  if (user.lastHwidResetAt) {
    const nextReset = new Date(user.lastHwidResetAt.getTime() + TWELVE_HOURS_MS);
    if (new Date() < nextReset) {
      await interaction.reply({
        content: `❌ HWID reset is on cooldown. Next reset: <t:${Math.floor(nextReset.getTime() / 1000)}:R>`,
        ephemeral: true,
      });
      return;
    }
  }

  await db
    .update(usersTable)
    .set({ hwid: null, lastHwidResetAt: new Date(), updatedAt: new Date() })
    .where(eq(usersTable.id, user.id));

  await logEvent(interaction.guildId, "hwid_reset", `HWID reset by ${interaction.user.tag} for panel ${panel.name}`, {
    panelId: panel.id,
    discordUserId: interaction.user.id,
  });

  await interaction.reply({ content: "✅ HWID reset. You can now run the script on a new device.", ephemeral: true });
}

async function handleGetStats(interaction: ButtonInteraction, panel: typeof panelsTable.$inferSelect): Promise<void> {
  const user = await getPanelUser(interaction.user.id, panel.id);
  if (!user) {
    await interaction.reply({ content: "❌ You are not registered for this panel.", ephemeral: true });
    return;
  }

  const status = user.status === "blacklisted" ? "Blacklisted" : user.expiresAt < new Date() ? "Expired" : "Active";
  const reason = user.status === "blacklisted" && user.blacklistedReason ? `\nReason: ${user.blacklistedReason}` : "";

  let keyField = "Key: `{KEY}` (not assigned)";
  if (user.licenseKeyId) {
    const [licenseKey] = await db
      .select()
      .from(licenseKeysTable)
      .where(eq(licenseKeysTable.id, user.licenseKeyId));
    if (licenseKey) {
      keyField = `Key: \`${licenseKey.key}\``;
    }
  }

  await interaction.reply({
    content:
      `📊 **Stats for ${panel.name}**\n\n` +
      `Status: **${status}**${reason}\n` +
      `Expires: ${user.expiresAt ? `<t:${Math.floor(user.expiresAt.getTime() / 1000)}:f>` : "N/A"}\n` +
      `${keyField}\n` +
      `HWID set: ${user.hwid ? "Yes" : "No"}\n` +
      `Last HWID reset: ${user.lastHwidResetAt ? `<t:${Math.floor(user.lastHwidResetAt.getTime() / 1000)}:R>` : "Never"}`,
    ephemeral: true,
  });
}

async function upsertDiscordSession(
  discordUserId: string,
  dashboardKeyId: number,
  guildId: string | null,
): Promise<void> {
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await db
    .insert(discordSessionsTable)
    .values({ discordUserId, dashboardKeyId, guildId, expiresAt })
    .onConflictDoUpdate({
      target: discordSessionsTable.discordUserId,
      set: { dashboardKeyId, guildId, expiresAt, createdAt: new Date() },
    });
}

async function getDiscordSession(discordUserId: string): Promise<typeof discordSessionsTable.$inferSelect | null> {
  const [session] = await db
    .select()
    .from(discordSessionsTable)
    .where(and(eq(discordSessionsTable.discordUserId, discordUserId), sql`${discordSessionsTable.expiresAt} > NOW()`));
  return session ?? null;
}

async function clearDiscordSession(discordUserId: string): Promise<void> {
  await db.delete(discordSessionsTable).where(eq(discordSessionsTable.discordUserId, discordUserId));
}

async function countLicenseKeysForDashboardKey(dashboardKeyId: number): Promise<number> {
  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(licenseKeysTable)
    .where(and(eq(licenseKeysTable.dashboardKeyId, dashboardKeyId), eq(licenseKeysTable.status, "active")));
  return total;
}

async function findPanel(input: string): Promise<typeof panelsTable.$inferSelect | null> {
  const numericId = Number(input);
  if (isNaN(numericId)) {
    const [panel] = await db.select().from(panelsTable).where(eq(panelsTable.name, input));
    return panel ?? null;
  }
  const [panel] = await db.select().from(panelsTable).where(eq(panelsTable.id, numericId));
  return panel ?? null;
}

async function getPanelUser(
  discordUserId: string,
  panelId: number,
): Promise<typeof usersTable.$inferSelect | null> {
  const [user] = await db
    .select()
    .from(usersTable)
    .where(and(eq(usersTable.discordUserId, discordUserId), eq(usersTable.panelId, panelId)));
  return user ?? null;
}

async function logEvent(
  guildId: string | null,
  eventType: string,
  description: string,
  metadata?: Record<string, unknown>,
): Promise<void> {
  if (guildId) {
    await db.insert(logsTable).values({
      guildId,
      eventType,
      description,
      metadata: metadata ?? {},
    });
  }

  if (guildId) {
    const settings = await db
      .select()
      .from(guildSettingsTable)
      .where(eq(guildSettingsTable.guildId, guildId))
      .then((rows) => rows[0]);

    if (settings?.logWebhookUrl) {
      const channelId = settings.logWebhookUrl;
      try {
        const client = discordClientRef;
        if (client) {
          const channel = await client.channels.fetch(channelId);
          if (channel?.isSendable()) {
            await channel.send({
              content: `\`[${eventType}]\` ${description}`,
            });
          }
        }
      } catch (err) {
        logger.error({ err, guildId, channelId }, "Failed to forward log to Discord channel");
      }
    }
  }
}

let discordClientRef: Client | null = null;

function inferApiBaseUrl(): string {
  const domains = process.env.REPLIT_DOMAINS;
  const dev = process.env.REPLIT_DEV_DOMAIN;
  if (domains) {
    return `https://${domains.split(/\s*,\s*/)[0]}`;
  }
  if (dev) {
    return `https://${dev}`;
  }
  return "http://localhost:8080";
}

export async function getBotGuilds(): Promise<{ id: string; name: string; icon_url: string | null; member_count: number; joined_at: string | null; last_valid_login_at: string | null }[]> {
  const client = discordClientRef;
  if (!client) return [];
  const dbSettings = await db.select().from(guildSettingsTable);
  const settingsMap = new Map(dbSettings.map((s) => [s.guildId, s]));

  return Promise.all(
    client.guilds.cache.map(async (guild) => {
      const settings = settingsMap.get(guild.id);
      return {
        id: guild.id,
        name: guild.name,
        icon_url: guild.iconURL({ size: 64 }) ?? null,
        member_count: guild.memberCount,
        joined_at: settings?.botJoinedAt?.toISOString() ?? null,
        last_valid_login_at: settings?.lastValidLoginAt?.toISOString() ?? null,
      };
    }),
  );
}

export async function leaveBotGuild(guildId: string): Promise<boolean> {
  const client = discordClientRef;
  if (!client) return false;
  const guild = await client.guilds.fetch(guildId).catch(() => null);
  if (!guild) return false;
  await guild.leave().catch((err) => {
    logger.error({ err, guildId }, "Failed to leave guild");
    throw err;
  });
  await logEvent(guildId, "guild_left", "Bot left server via admin dashboard");
  return true;
}

function startFreeTrialCleanup(client: Client): void {
  setInterval(async () => {
    try {
      const expired = await db
        .select()
        .from(freeTrialsTable)
        .where(sql`${freeTrialsTable.expiresAt} < NOW()`);

      for (const trial of expired) {
        const guild = await client.guilds.fetch(trial.guildId).catch(() => null);
        if (guild) {
          await guild.leave().catch((err) => {
            logger.error({ err, guildId: trial.guildId }, "Failed to leave guild after free trial expiry");
          });
          await logEvent(trial.guildId, "free_trial_expired", "Bot left server after free trial expired");
        }
        await db.delete(freeTrialsTable).where(eq(freeTrialsTable.guildId, trial.guildId));
      }
    } catch (err) {
      logger.error({ err }, "Free trial cleanup error");
    }
  }, 60 * 60 * 1000); // check every hour
}

function startAutoLeaveCleanup(client: Client): void {
  const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
  setInterval(async () => {
    try {
      const settings = await db.select().from(guildSettingsTable);
      const freeTrials = await db.select({ guildId: freeTrialsTable.guildId }).from(freeTrialsTable);
      const freeTrialGuildIds = new Set(freeTrials.map((t) => t.guildId));
      const now = Date.now();
      for (const setting of settings) {
        if (!setting.botJoinedAt) continue;
        const joinedAt = setting.botJoinedAt.getTime();
        const hasValidLogin = setting.lastValidLoginAt && setting.lastValidLoginAt.getTime() >= joinedAt;
        const hasFreeTrial = freeTrialGuildIds.has(setting.guildId);
        if (!hasValidLogin && !hasFreeTrial && now - joinedAt > FIFTEEN_MINUTES_MS) {
          const guild = await client.guilds.fetch(setting.guildId).catch(() => null);
          if (guild) {
            await guild.leave().catch((err) => {
              logger.error({ err, guildId: setting.guildId }, "Failed to auto-leave guild");
            });
            await logEvent(setting.guildId, "guild_auto_left", "Bot left server after 15 minutes with no valid login");
          }
        }
      }
    } catch (err) {
      logger.error({ err }, "Auto-leave cleanup error");
    }
  }, 60 * 1000); // check every minute
}
