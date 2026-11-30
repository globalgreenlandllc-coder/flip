# RenoFlip Chrome extension

Reads a listing page through your own browser, where Zillow and Redfin
already let you in, and adds an "Analyze in RenoFlip" button on listing pages.

Install (unpacked, until it is on the Chrome Web Store):

1. Download and unzip `renoflip-extension.zip` from the app (Browser button),
   or use this folder.
2. Open `chrome://extensions`, turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the folder.

Then in RenoFlip (www.renoflip.app), paste a listing link and press Analyze:
the app fetches the page through the extension. Or click "Analyze in
RenoFlip" on any listing: it opens www.renoflip.app with the listing.

On a Zillow page the button hands over the home's whole photo gallery, read
from the page's own data (`zillow-gallery.js`, version 0.3.0 and later), not
just the few photos the page shows at the top.

**After an update:** download and unzip `renoflip-extension.zip` again over the
old folder, then open `chrome://extensions` and press the reload arrow on its
card (called RenoFlip from version 0.4.0; "flip" before). Chrome keeps
running the old scripts until you do. Version 0.4.0 opens www.renoflip.app
and works on it; earlier versions open flip-nu-five.vercel.app. Version 0.4.1
no longer asks for the "tabs" permission, so Chrome no longer says it can
"read your browsing history".

Permissions (version 0.4.1): it can read Zillow, Redfin, Realtor and Trulia
pages, with your own session there (to fetch the listing you asked for, and to
open it in a background tab for a few seconds when the site challenges a plain
fetch: "scripting" reads that one tab, which it opens and closes itself), and
it talks to the RenoFlip app pages (www.renoflip.app; the old
flip-nu-five.vercel.app address still works). Nothing else: no "tabs"
permission, so it cannot see your other tabs or your browsing history.
