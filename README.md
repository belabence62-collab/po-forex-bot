import os
import time
import yfinance as yf
import ta
from telegram import Update
from telegram.ext import Updater, CommandHandler, CallbackContext

# ====== TELEGRAM ADATOK (Railway Variables-ben legyenek) ======
TOKEN = os.getenv("8234300724:AAFT4EQqgKXegAe7GyFc8ytL84-14K-vjWY")
CHAT_ID = int(os.getenv("6632474827"))

# ====== FOREX PÁROK (TELJES LISTA) ======
FOREX_PAIRS = [
"EURUSD=X","GBPUSD=X","USDJPY=X","USDCHF=X",
"AUDUSD=X","USDCAD=X","NZDUSD=X",
"EURGBP=X","EURJPY=X","EURCHF=X","EURAUD=X",
"EURCAD=X","EURNZD=X",
"GBPJPY=X","GBPCHF=X","GBPAUD=X","GBPCAD=X","GBPNZD=X",
"AUDJPY=X","AUDCHF=X","AUDCAD=X","AUDNZD=X",
"CADJPY=X","CHFJPY=X","NZDJPY=X"
]

bot_running = False

# ====== PARANCSOK ======
def start(update: Update, context: CallbackContext):
global bot_running
bot_running = True
update.message.reply_text(
"✅ JELZŐ BOT ELINDULT\n"
"📊 Minden forex pár figyelve\n"
"🔔 Hangos jelzések BE"
)

def stop(update: Update, context: CallbackContext):
global bot_running
bot_running = False
update.message.reply_text("⛔ Bot leállítva")

# ====== JELZÉS LOGIKA ======
def get_signal(pair):
df = yf.download(pair, period="1d", interval="1m", progress=False)

if df.empty:
return None

close = df["Close"]
rsi = ta.momentum.RSIIndicator(close, window=14).rsi()
vortex = ta.trend.VortexIndicator(df["High"], df["Low"], close)

if rsi.iloc[-1] < 30 and vortex.vortex_indicator_pos().iloc[-1] > vortex.vortex_indicator_neg().iloc[-1]:
return "📈 CALL"
if rsi.iloc[-1] > 70 and vortex.vortex_indicator_neg().iloc[-1] > vortex.vortex_indicator_pos().iloc[-1]:
return "📉 PUT"
return None

# ====== FŐ FUTÓ CIKLUS ======
def worker(context: CallbackContext):
if not bot_running:
return

for pair in FOREX_PAIRS:
signal = get_signal(pair)
if signal:
context.bot.send_message(
chat_id=CHAT_ID,
text=(
"🚨🔥 HANGJELZÉS – POCKET OPTION 🔥🚨\n\n"
f"💱 Pár: {pair.replace('=X','')}\n"
"⏱ Idő: M1\n"
f"📊 Jelzés: {signal}\n"
"⏳ Lejárat: 1 perc\n\n"
"⚠️ Martingale: MAX 1x\n"
"❗ DEMO ajánlott"
),
disable_notification=False
)
time.sleep(60)

# ====== INDÍTÁS ======
def main():
updater = Updater(TOKEN)
dp = updater.dispatcher

dp.add_handler(CommandHandler("start", start))
dp.add_handler(CommandHandler("stop", stop))

updater.job_queue.run_repeating(worker, interval=60, first=10)

updater.start_polling()
updater.idle()

if __name__ == "__main__":
main()
