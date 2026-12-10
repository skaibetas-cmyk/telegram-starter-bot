import { InlineKeyboard } from "grammy"
import fs from "node:fs/promises"
import path from "node:path"

const ADMIN_ID = 5927914429
const WALLET = "TR8UdnZ8XsGJLqw6cY8TUb3c4vWrwEgdJz"
const DATA_DIR = path.join(process.cwd(), "data")
const DATA_FILE = path.join(DATA_DIR, "stone-shop.json")

let data = { products: [], orders: [], nextProductId: 1, nextOrderId: 1 }
const carts = new Map()
const addingProduct = new Set()

async function saveData() {
  await fs.mkdir(DATA_DIR, { recursive: true })
  await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2), "utf8")
}

async function loadData() {
  try {
    data = JSON.parse(await fs.readFile(DATA_FILE, "utf8"))
  } catch {
    await saveData()
  }
}

function isAdmin(ctx) {
  return ctx.from?.id === ADMIN_ID
}

function shopKeyboard() {
  return new InlineKeyboard()
    .text("💎 Prekės", "shop")
    .row()
    .text("🛒 Mano krepšelis", "cart")
}

export function registerCommands(bot) {
  loadData()

  bot.command("start", async (ctx) => {
    await ctx.reply(
      `Sveiki atvykę į „Stone“! 💎\n\nČia rasite mineralų ir papuošalų.\nPasirinkite, ką norite daryti:`,
      { reply_markup: shopKeyboard() },
    )
  })

  bot.command("help", (ctx) =>
    ctx.reply("Komandos:\n/start – parduotuvė\n/shop – prekių katalogas\n/cart – krepšelis\n\nAdministratoriui:\n/admin – valdymas\n/add – pridėti prekę\n/delete ID – ištrinti prekę\n/paid ID – pažymėti užsakymą apmokėtu"),
  )

  bot.command("shop", (ctx) => showProducts(ctx))
  bot.command("cart", (ctx) => showCart(ctx))

  bot.command("admin", async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply("Ši funkcija skirta tik administratoriui.")
    const keyboard = new InlineKeyboard()
      .text("➕ Pridėti prekę", "admin_add")
      .row()
      .text("📦 Užsakymai", "admin_orders")
      .row()
      .text("💎 Prekių katalogas", "shop")
    await ctx.reply("„Stone“ administravimas", { reply_markup: keyboard })
  })

  bot.command("add", async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply("Neturite administratoriaus teisių.")
    addingProduct.add(ctx.from.id)
    await ctx.reply(
      "Atsiųskite naujos prekės informaciją viena eilute tokiu formatu:\n\nPrekės pavadinimas | Kaina USDT | Aprašymas\n\nPavyzdys:\nRožinis kvarcas | 15 | Natūralus mineralas",
    )
  })

  bot.command("delete", async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply("Neturite administratoriaus teisių.")
    const id = Number(ctx.match)
    const product = data.products.find((p) => p.id === id)
    if (!product) return ctx.reply("Tokios prekės neradau.")
    data.products = data.products.filter((p) => p.id !== id)
    await saveData()
    await ctx.reply(`Prekė „${product.name}“ ištrinta.`)
  })

  bot.command("paid", async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply("Neturite administratoriaus teisių.")
    const id = Number(ctx.match)
    const order = data.orders.find((o) => o.id === id)
    if (!order) return ctx.reply("Tokio užsakymo neradau.")
    order.status = "Apmokėta (patvirtino administratorius)"
    await saveData()
    await ctx.reply(`Užsakymas #${id} pažymėtas kaip apmokėtas.`)
    try {
      await bot.api.sendMessage(order.userId, `Jūsų užsakymo #${id} mokėjimas patvirtintas. Ačiū! 💎`)
    } catch {}
  })

  bot.callbackQuery("shop", async (ctx) => {
    await ctx.answerCallbackQuery()
    await showProducts(ctx)
  })

  bot.callbackQuery("cart", async (ctx) => {
    await ctx.answerCallbackQuery()
    await showCart(ctx)
  })

  bot.callbackQuery("admin_add", async (ctx) => {
    await ctx.answerCallbackQuery()
    if (!isAdmin(ctx)) return
    addingProduct.add(ctx.from.id)
    await ctx.reply("Atsiųskite: Pavadinimas | Kaina USDT | Aprašymas")
  })

  bot.callbackQuery("admin_orders", async (ctx) => {
    await ctx.answerCallbackQuery()
    if (!isAdmin(ctx)) return
    if (!data.orders.length) return ctx.reply("Užsakymų dar nėra.")
    const lines = data.orders.slice(-20).map((o) =>
      `#${o.id} – ${o.items.map((i) => i.name).join(", ")}\nSuma: ${o.total} USDT\nBūsena: ${o.status}\nPirkėjo ID: ${o.userId}`,
    )
    await ctx.reply("Paskutiniai užsakymai:\n\n" + lines.join("\n\n"))
  })

  bot.callbackQuery(/^product:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery()
    const id = Number(ctx.match[1])
    const product = data.products.find((p) => p.id === id)
    if (!product) return ctx.reply("Šios prekės nebėra.")
    const keyboard = new InlineKeyboard()
      .text("🛒 Į krepšelį", `add:${id}`)
      .row()
      .text("⬅️ Į katalogą", "shop")
    await ctx.reply(
      `💎 ${product.name}\n\n${product.description}\n\nKaina: ${product.price} USDT`,
      { reply_markup: keyboard },
    )
  })

  bot.callbackQuery(/^add:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery({ text: "Prekė įdėta į krepšelį!" })
    const id = Number(ctx.match[1])
    const product = data.products.find((p) => p.id === id)
    if (!product) return ctx.reply("Šios prekės nebėra.")
    const cart = carts.get(ctx.from.id) || []
    cart.push(id)
    carts.set(ctx.from.id, cart)
    await ctx.reply(`„${product.name}“ įdėta į krepšelį.`, {
      reply_markup: shopKeyboard(),
    })
  })

  bot.callbackQuery("checkout", async (ctx) => {
    await ctx.answerCallbackQuery()
    const ids = carts.get(ctx.from.id) || []
    if (!ids.length) return ctx.reply("Krepšelis tuščias.")
    const items = ids.map((id) => data.products.find((p) => p.id === id)).filter(Boolean)
    if (!items.length) return ctx.reply("Prekių krepšelyje nebėra.")
    const total = Number(items.reduce((sum, p) => sum + p.price, 0).toFixed(2))
    const order = {
      id: data.nextOrderId++,
      userId: ctx.from.id,
      items: items.map((p) => ({ name: p.name, price: p.price })),
      total,
      status: "Laukiama mokėjimo patvirtinimo",
      createdAt: new Date().toISOString(),
    }
    data.orders.push(order)
    carts.delete(ctx.from.id)
    await saveData()

    await ctx.reply(
      `Užsakymas #${order.id} užregistruotas! 💎\n\nPrekės: ${items.map((p) => p.name).join(", ")}\nSuma: ${total} USDT\n\nMokėjimo tinklas: TRON (TRC20)\nGavėjo piniginė:\n${WALLET}\n\nAtlikę mokėjimą, išsaugokite operacijos ID (TXID) ir susisiekite su parduotuve. Užsakymas bus patvirtintas tik patikrinus mokėjimą.`,
    )

    try {
      await bot.api.sendMessage(
        ADMIN_ID,
        `Naujas užsakymas #${order.id}\nSuma: ${total} USDT\nPrekės: ${items.map((p) => p.name).join(", ")}\nPirkėjo ID: ${ctx.from.id}`,
      )
    } catch {}
  })

  bot.on("message:text", async (ctx) => {
    if (!addingProduct.has(ctx.from.id)) return
    if (!isAdmin(ctx)) return
    if (ctx.message.text.startsWith("/")) return

    const parts = ctx.message.text.split("|").map((x) => x.trim())
    if (parts.length < 3 || !parts[0] || !parts[1] || !parts[2]) {
      return ctx.reply("Neteisingas formatas. Naudokite: Pavadinimas | Kaina USDT | Aprašymas")
    }

    const price = Number(parts[1].replace(",", "."))
    if (!Number.isFinite(price) || price <= 0) {
      return ctx.reply("Kaina turi būti teigiamas skaičius. Bandykite dar kartą.")
    }

    const product = {
      id: data.nextProductId++,
      name: parts[0],
      price,
      description: parts.slice(2).join(" | "),
    }
    data.products.push(product)
    addingProduct.delete(ctx.from.id)
    await saveData()
    await ctx.reply(`Prekė pridėta! 💎\n\n${product.name}\n${product.price} USDT\nPrekės ID: ${product.id}`)
  })
}

async function showProducts(ctx) {
  if (!data.products.length) {
    return ctx.reply("Parduotuvė ruošiama. Prekių dar nėra.")
  }
  const keyboard = new InlineKeyboard()
  for (const product of data.products) {
    keyboard.text(`${product.name} – ${product.price} USDT`, `product:${product.id}`).row()
  }
  keyboard.text("🛒 Mano krepšelis", "cart")
  await ctx.reply("💎 „Stone“ prekių katalogas:", { reply_markup: keyboard })
}

async function showCart(ctx) {
  const ids = carts.get(ctx.from.id) || []
  const items = ids.map((id) => data.products.find((p) => p.id === id)).filter(Boolean)
  if (!items.length) return ctx.reply("Jūsų krepšelis tuščias.")
  const total = items.reduce((sum, p) => sum + p.price, 0)
  const keyboard = new InlineKeyboard().text("✅ Užsakyti", "checkout")
  await ctx.reply(
    `🛒 Jūsų krepšelis:\n\n${items.map((p) => `${p.name} – ${p.price} USDT`).join("\n")}\n\nIš viso: ${total.toFixed(2)} USDT`,
    { reply_markup: keyboard },
  )
}
