# FEAT-033: Telegram job posts and candidate export

- Status: Shipped (rebuilt app only)
- Journey: 03, 06

## Outcome
- **Telegram:** a company saves its own bot token and channel in Messaging settings (free, from @BotFather) and can post a role's job text to its channel from Post & Share, after a confirmation. Like LinkedIn, posting is refused while the app runs on localhost, because the apply link would not open for anyone else. A test message works anywhere.
- **Export:** the candidates of a role can be downloaded as a CSV file, or sent to a new Google Sheet in the company's own Drive (needs the spreadsheets permission, asked when Google is connected).

## Rules
- Cells are written as text, and cells that start with `=`, `+`, `-` or `@` are neutralised so a candidate's text cannot become a formula.
- The bot token is stored encrypted (ADR-0018) and never sent back to the browser.
- The export holds candidate personal data and goes only to the person who asked for it.
