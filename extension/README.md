# flip Chrome extension

Reads a listing page through your own browser, where Zillow and Redfin
already let you in, and adds an "Analyze in flip" button on listing pages.

Install (unpacked, until it is on the Chrome Web Store):

1. Download and unzip `flip-extension.zip` from the app, or use this folder.
2. Open `chrome://extensions`, turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the folder.

Then in flip, paste a listing link and press Analyze: the app fetches the
page through the extension. Or click "Analyze in flip" on any listing.

On a Zillow page the button hands over the home's whole photo gallery, read
from the page's own data (`zillow-gallery.js`, version 0.3.0 and later), not
just the few photos the page shows at the top.

**After an update:** download and unzip `flip-extension.zip` again over the
old folder, then open `chrome://extensions` and press the reload arrow on the
flip card. Chrome keeps running the old scripts until you do.

Permissions: it can read Zillow, Redfin, Realtor and Trulia pages (to fetch
the listing you asked for, and to open it in a background tab when the site
challenges a plain fetch), and it talks to the flip app pages. Nothing else.
