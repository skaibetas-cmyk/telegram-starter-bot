import { InlineKeyboard } from "grammy"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"

// „Stone“ parduotuvės nustatymai
const ADMIN_ID = 5927914429
const WALLET = "TR8UdnZ8XsGJLqw6cY8TUb3c4vWrwEgdJz"
const DATA_DIR = path.join(process.cwd(), "data")
const DATA_FILE = path.join(DATA_DIR, "stone-shop.json")

const emptyData = () => ({
  products: [],
  carts: {},
  orders: [],
  pendingAddress: {},
  nextProductId: 1,
  nextOrderId: 1,
})

async function loadData() {
  await mkdir(DATA_DIR, { recursive: true })
  try {
    return { ...emptyData(), ...JSON.parse(await readFile(DATA_FILE, "utf8")) }
  } catch {
    return emptyData()
  }
}

function registerCommands(bot) {
  const storeReady = loadData()

  async function save(data) {
    await writeFile(DATA_FILE, JSON.stringify(data, null, 2), "utf8")
  }

  function isAdmin(ctx) {
    return ctx.from?.id === ADMIN_ID
  }

  function mainKeyboard() {
    return new InlineKeyboard()
      .text("🛍️ Prekių katalogas", "catalog")
      .row()
      .text("🛒 Mano krepšelis", "cart")
  }

  function adminKeyboard() {
    return new InlineKeyboard()
      .text("🛍️ Katalogas", "catalog")
      .text("🛒 Krepšelis", "cart")
  }

  bot.command("start", async (ctx) => {
    await ctx.reply(
      `Sveiki atvykę į „Stone“! 💎

Čia rasite mineralų ir papuošalų.
Pasirinkite, ką norite apžiūrėti:`,
      { reply_markup: mainKeyboard() },
    )
  })

  bot.command("help", async (ctx) => {
    await ctx.reply(
      `„Stone“ parduotuvės komandos:

/start – pradžia
/catalog – prekių katalogas
/cart – mano krepšelis
/cancel – atšaukti užsakymo pateikimą

Jei reikia pagalbos, parašykite parduotuvės administratoriui.`,
    )
  })

  bot.command("catalog", async (ctx) => {
    await showCatalog(ctx)
  })

  async function showCatalog(ctx) {
    const data = await storeReady
    const products = data.products.filter((p) => p.active !== false)

    if (!products.length) {
      await ctx.reply("Kol kas prekių nėra. Netrukus papildysime katalogą. 💎")
      return
    }

    const keyboard = new InlineKeyboard()

    for (const product of products) {
      keyboard
        .text(`${product.name} – ${product.price.toFixed(2)} USDT`, `view:${product.id}`)
        .row()
    }

    keyboard.text("🛒 Mano krepšelis", "cart")

    await ctx.reply("💎 „Stone“ prekių katalogas:", {
      reply_markup: keyboard,
    })
  }

  bot.command("cart", async (ctx) => {
    await showCart(ctx)
  })

  async function showCart(ctx) {
    const data = await storeReady
    const userId = String(ctx.from.id)
    const cart = data.carts[userId] || {}
    const entries = Object.entries(cart).filter(([, qty]) => qty > 0)

    if (!entries.length) {
      await ctx.reply("Tavo krepšelis tuščias. 🛒", {
        reply_markup: mainKeyboard(),
      })
      return
    }

    let total = 0
    const keyboard = new InlineKeyboard()
    const lines = ["🛒 **Tavo krepšelis:**", ""]

    for (const [id, qty] of entries) {
      const product = data.products.find((p) => String(p.id) === id && p.active !== false)
      if (!product) continue

      const sum = product.price * qty
      total += sum
      lines.push(`${product.name} × ${qty} – ${sum.toFixed(2)} USDT`)
      keyboard.text(`❌ Pašalinti: ${product.name}`, `remove:${id}`).row()
    }

    lines.push("", `**Iš viso: ${total.toFixed(2)} USDT**`)
    keyboard.text("✅ Užsakyti", "checkout").row()
    keyboard.text("💎 Grįžti į katalogą", "catalog")

    await ctx.reply(lines.join("\n"), {
      parse_mode: "Markdown",
      reply_markup: keyboard,
    })
  }

  bot.callbackQuery("catalog", async (ctx) => {
    await ctx.answerCallbackQuery()
    await showCatalog(ctx)
  })

  bot.callbackQuery("cart", async (ctx) => {
    await ctx.answerCallbackQuery()
    await showCart(ctx)
  })

  bot.on("callback_query:data", async (ctx) => {
    const data = await storeReady
    const action = ctx.callbackQuery.data
    const userId = String(ctx.from.id)

    if (action.startsWith("view:")) {
      const id = action.slice(5)
      const product = data.products.find((p) => String(p.id) === id && p.active !== false)

      await ctx.answerCallbackQuery()

      if (!product) {
        await ctx.reply("Šios prekės nebėra.")
        return
      }

      const keyboard = new InlineKeyboard()
        .text("➕ Į krepšelį", `add:${id}`)
        .row()
        .text("🛒 Krepšelis", "cart")
        .text("⬅️ Katalogas", "catalog")

      await ctx.reply(
        `💎 **${product.name}**\n\n${product.description || "Aprašymas ruošiamas."}\n\nKaina: **${product.price.toFixed(2)} USDT**`,
        { parse_mode: "Markdown", reply_markup: keyboard },
      )
      return
    }

    if (action.startsWith("add:")) {
      const id = action.slice(4)
      const product = data.products.find((p) => String(p.id) === id && p.active !== false)

      await ctx.answerCallbackQuery()

      if (!product) {
        await ctx.reply("Šios prekės nebėra.")
        return
      }

      data.carts[userId] ||= {}
      data.carts[userId][id] = (data.carts[userId][id] || 0) + 1
      await save(data)

      await ctx.reply(`✅ „${product.name}“ įdėta į krepšelį.`, {
        reply_markup: mainKeyboard(),
      })
      return
    }

    if (action.startsWith("remove:")) {
      const id = action.slice(7)
      if (data.carts[userId]) {
        delete data.carts[userId][id]
        await save(data)
      }

      await ctx.answerCallbackQuery({ text: "Prekė pašalinta." })
      await showCart(ctx)
      return
    }

    if (action === "checkout") {
      const cart = data.carts[userId] || {}
      const hasItems = Object.values(cart).some((qty) => qty > 0)

      await ctx.answerCallbackQuery()

      if (!hasItems) {
        await ctx.reply("Krepšelis tuščias.")
        return
      }

      data.pendingAddress[userId] = true
      await save(data)

      await ctx.reply(
        "📦 Parašykite pristatymo adresą ir kontaktinį telefono numerį vienoje žinutėje.\n\nNorėdami atšaukti, įrašykite /cancel.",
      )
    }
  })

  bot.command("cancel", async (ctx) => {
    const data = await storeReady
    delete data.pendingAddress[String(ctx.from.id)]
    await save(data)
    await ctx.reply("Užsakymo pateikimas atšauktas.", {
      reply_markup: mainKeyboard(),
    })
  })

  // Kliento pristatymo duomenys ir užsakymo sukūrimas
  bot.on("message:text", async (ctx) => {
    const text = ctx.message.text
    if (text.startsWith("/")) return

    const data = await storeReady
    const userId = String(ctx.from.id)

    if (!data.pendingAddress[userId]) return

    const cart = data.carts[userId] || {}
    const items = []
    let total = 0

    for (const [id, qty] of Object.entries(cart)) {
      const product = data.products.find((p) => String(p.id) === id && p.active !== false)
      if (!product || qty < 1) continue

      items.push({
        productId: product.id,
        name: product.name,
        price: product.price,
        quantity: qty,
      })
      total += product.price * qty
    }

    if (!items.length) {
      delete data.pendingAddress[userId]
      await save(data)
      await ctx.reply("Krepšelis tuščias. Pasirinkite prekių katalogą.")
      return
    }

    const order = {
      id: data.nextOrderId++,
      userId: ctx.from.id,
      username: ctx.from.username || "",
      customerName: ctx.from.first_name || "",
      address: text,
      items,
      total: Number(total.toFixed(2)),
      status: "awaiting_payment",
      createdAt: new Date().toISOString(),
    }

    data.orders.push(order)
    delete data.carts[userId]
    delete data.pendingAddress[userId]
    await save(data)

    const itemLines = items
      .map((item) => `${item.name} × ${item.quantity}`)
      .join("\n")

    await ctx.reply(
      `✅ Užsakymas Nr. ${order.id} sukurtas!

Prekės:
${itemLines}

Suma: ${order.total.toFixed(2)} USDT

💳 Mokėjimas USDT TRC20

Gavėjo piniginė:
${WALLET}

Pervedę pinigus, atsiųskite administratoriui operacijos (TXID) numerį.

⚠️ Užsakymas bus patvirtintas tik administratoriui patikrinus mokėjimą.`,
    )

    try {
      await ctx.api.sendMessage(
        ADMIN_ID,
        `🛍️ NAUJAS UŽSAKYMAS Nr. ${order.id}

Klientas: ${order.customerName}
Telegram ID: ${order.userId}
${order.username ? `Vartotojo vardas: @${order.username}` : ""}

Prekės:
${itemLines}

Suma: ${order.total.toFixed(2)} USDT

Pristatymo duomenys:
${order.address}

Mokėjimo būsena: LAUKIAMA

Patvirtinti po patikrinimo: /paid ${order.id}`,
      )
    } catch (error) {
      console.error("Nepavyko išsiųsti pranešimo administratoriui:", error)
    }
  })

  // Administratoriaus komandos
  bot.command("admin", async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply("Neturite administratoriaus teisių.")

    await ctx.reply(
      `⚙️ „Stone“ administravimas

/add Pavadinimas | Kaina | Aprašymas
/remove ID – pašalinti prekę
/stock ID Kiekis – nustatyti likutį
/products – peržiūrėti prekes
/orders – peržiūrėti užsakymus
/paid ID – patvirtinti patikrintą mokėjimą`,
    )
  })

  bot.command("add", async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply("Neturite administratoriaus teisių.")

    const data = await storeReady
    const input = ctx.message.text.replace(/^\/add\s*/, "")
    const parts = input.split("|").map((part) => part.trim())

    if (parts.length < 2 || !parts[0] || !Number.isFinite(Number(parts[1])) || Number(parts[1]) <= 0) {
      return ctx.reply("Naudojimas:\n/add Pavadinimas | Kaina | Aprašymas")
    }

    const product = {
      id: data.nextProductId++,
      name: parts[0],
      price: Number(Number(parts[1]).toFixed(2)),
      description: parts.slice(2).join(" | ") || "Aprašymas ruošiamas.",
      stock: 0,
      active: true,
    }

    data.products.push(product)
    await save(data)

    await ctx.reply(
      `✅ Prekė pridėta!\nID: ${product.id}\nPavadinimas: ${product.name}\nKaina: ${product.price.toFixed(2)} USDT`,
    )
  })

  bot.command("remove", async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply("Neturite administratoriaus teisių.")

    const data = await storeReady
    const id = Number(ctx.message.text.split(/\s+/)[1])
    const product = data.products.find((p) => p.id === id)

    if (!product) return ctx.reply("Tokios prekės neradau.")

    product.active = false
    await save(data)
    await ctx.reply(`✅ Prekė „${product.name}“ pašalinta iš katalogo.`)
  })

  bot.command("stock", async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply("Neturite administratoriaus teisių.")

    const data = await storeReady
    const [, idText, qtyText] = ctx.message.text.split(/\s+/)
    const product = data.products.find((p) => p.id === Number(idText))
    const qty = Number(qtyText)

    if (!product || !Number.isInteger(qty) || qty < 0) {
      return ctx.reply("Naudojimas: /stock ID Kiekis")
    }

    product.stock = qty
    await save(data)
    await ctx.reply(`✅ „${product.name}“ likutis nustatytas: ${qty}.`)
  })

  bot.command("products", async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply("Neturite administratoriaus teisių.")

    const data = await storeReady
    if (!data.products.length) return ctx.reply("Prekių dar nėra.")

    const lines = data.products.map(
      (p) => `${p.active === false ? "❌" : "💎"} ID ${p.id}: ${p.name} – ${p.price.toFixed(2)} USDT; likutis: ${p.stock ?? 0}`,
    )

    await ctx.reply(lines.join("\n"))
  })

  bot.command("orders", async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply("Neturite administratoriaus teisių.")

    const data = await storeReady
    if (!data.orders.length) return ctx.reply("Užsakymų dar nėra.")

    const lines = data.orders.slice(-20).map(
      (o) => `Nr. ${o.id} – ${o.total.toFixed(2)} USDT – ${o.status === "paid" ? "APMOKĖTA" : "LAUKIAMA"} – klientas ${o.userId}`,
    )

    await ctx.reply(lines.join("\n"))
  })

  bot.command("paid", async (ctx) => {
    if (!isAdmin(ctx)) return ctx.reply("Neturite administratoriaus teisių.")

    const data = await storeReady
    const id = Number(ctx.message.text.split(/\s+/)[1])
    const order = data.orders.find((o) => o.id === id)

    if (!order) return ctx.reply("Tokio užsakymo neradau.")

    order.status = "paid"
    order.paidAt = new Date().toISOString()
    await save(data)

    await ctx.reply(`✅ Užsakymas Nr. ${id} pažymėtas kaip apmokėtas.`)

    try {
      await ctx.api.sendMessage(
        order.userId,
        `✅ Jūsų užsakymo Nr. ${id} mokėjimas patvirtintas! Ačiū, kad perkate „Stone“.`,
      )
    } catch (error) {
      console.error("Nepavyko pranešti klientui:", error)
    }
  })
}

export { registerCommands }