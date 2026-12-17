# Starta Maktspelet – från strömkabel till spel

*För personal som startar stationen (inspiratörer m.fl.). Inga tekniska förkunskaper behövs.*

Ordningen spelar nästan ingen roll: spelservern startar av sig själv när spelledar-datorn
bootar, och bänkarna loggar in och öppnar spelet själva. En bänk väntar upp till 3 minuter
på servern – kommer servern upp senare än så, tryck **Ladda om skärmen** på den bänken.

## 1. Ström och nät
- Sätt i strömmen till alla fem datorerna: **spelledaren** + bänkarna **Oxen, Björnen, Räven, Örnen**.
- Sätt i strömmen till **riggen** (ljus/ljud).
- Wifi-routern ska vara igång. Allt går över wifi – ingen kabel behövs.

## 2. Starta spelledaren (gärna först)
- Tryck på strömknappen. Datorn loggar in själv och spelet startar i bakgrunden.
- Lösenord behövs bara om skärmen hunnit låsas (efter 15 min utan användning).

## 3. Starta bänkarna
- Tryck på strömknappen på varje bänk. Efter ungefär en minut kommer spelet upp av sig självt.
- Kom en bänk inte upp, eller står det **"Webbplatsen kan inte nås"**? Tryck **Ladda om skärmen**
  på bänkens skrivbord. Syns bara skrivbordet: tryck **Starta Oxen / Björnen / Räven / Örnen**.

## 4. Öppna spelledarpulten
- Pulten och coachen till iPaden öppnas av sig själva när spelledardatorn startar. Kommer pulten inte
  upp inom ett par minuter: tryck **Öppna spelledar-pulten** på skrivbordet.
- iPaden: anslut till samma wifi och skriv in adressen som står i pultens **COACH**-ruta
  (t.ex. `http://192.168.0.70:8790`). Läs alltid adressen i pulten – den kan ändras.

## 5. Kontrollera innan gruppen kommer
- Pultens **VERSION**-kort visar alla fyra bänkarna i grönt.
- Tryck **Testa riggen** på spelledaren: ljuslisten ska lysa grönt i 2 sekunder.
  Förblir den mörk → tryck **Hälsokoll** och kontrollera att riggen är påslagen.

## Om något strular
| Problem | Gör så här |
|---|---|
| En bänk har hängt sig | **Ladda om skärmen** på den bänken |
| Spelet ska börja om helt | **Starta om spelet** på spelledaren |
| Ljuset funkar inte, men spelet gör det | **Starta om riggen** på spelledaren |
| Allt verkar konstigt | **Hälsokoll** på spelledaren – visar vad som lever och inte |

## Bra att veta
- Riggen styrs via en separat enhet i nätet. Är den avstängd fungerar spelet, men inte ljuset.
- Bänkarna har inget skärmlås. Spelledaren låser efter 15 minuter.
- Introfilmen ligger på varje bänks egen disk – den behöver inget internet.
- Teknisk bakgrund: `drift/mint/README-MINT.md`.
