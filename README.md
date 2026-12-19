# **This is the site repository of [js.maserplay.ru](https://js.maserplay.ru)**
![Main page screenshot.](./images_for_readme/main_page.png)

On this site, I am experimenting with different javascript, typescript and node.js solutions.

The main page uses the GitHub API to parse the /content folder and convert the received data into a table from the cards. 
- All my experiments are stored in the /content folder.

# Building
To build this site install Node.js 20.19.0 or newer (Node.js 24 LTS recommended) and `git`
and run following commands:

- `git clone https://github.com/MaserPlay/js_site.git`  To clone git repository
- `npm ci`  To install the locked project dependencies
- `npm run build -- ` To build server to build dir. Add the following args, if need: `--clear` to clear build repo *or* `--watch` to enable incremental watch mode *or* `--start` to start server *or* `--open` to open browser with server.
- `npm start` To run server. Add the following args, if need: `--open` to open browser with server.

# Main website
My main website is [maserplay.ru](https://maserplay.ru).