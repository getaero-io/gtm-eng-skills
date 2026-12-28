# The page on this computer

## C. Local page

- **Clicks are queued, not sent.** The page saves each click in `RUN` and shows how many are waiting. Nothing happens until you run `wait`, so tell the user that when you give them the link.
- **The loop.** A local page can't start a turn for you, so stay on the line while the user works:
  1. Write the page, give the link, then run `wait`. It returns within a second of a click.
  2. Handle every request it returns, oldest first, and write the result to the page.
  3. Run `tam_page.py done RUN <id>…` for what you finished, then `wait` again. A request you never mark done comes back.
  4. If `wait` times out twice in a row, end your turn with one line: "I'll pick up your changes when you say **Check my TAM page**." Never poll longer than that.
- **On "Check my TAM page":** run `wait --timeout 1`, handle what it returns, then go back to the loop. If the page won't load, start `serve` again on the same `RUN` and port: nothing is lost.
- **When the user is done,** stop the server.
