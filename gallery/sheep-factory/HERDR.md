# Sheep Factory for Herdr Desktop

## Install a release

Use Apple Silicon macOS, Herdr Desktop with Herdr Core, Node 24.12 or newer and Git. The local worker sandbox must be available.

Download the versioned `sheep-factory-VERSION.tar.gz` and `SHA256SUMS` from the same Sheep Factory release. In the directory containing both files, substitute the published version and run:

```sh
shasum -a 256 -c SHA256SUMS &&
tar -xzf sheep-factory-VERSION.tar.gz &&
node sheep-factory-VERSION/src/panel/release.ts install
```

The installer prints the absolute `cli` path and places the engine under `${XDG_DATA_HOME:-$HOME/.local/share}/sheep-factory/versions`. The extracted download can be removed after installation. Open **Sheep Factory** from the command palette in a local Git checkout and follow setup. If macOS asks for access to the folder that holds your project, such as Desktop or Documents, select **Allow**. You can change this under **System Settings → Privacy & Security → Files and Folders**. Sign in to a [worker harness](https://github.com/lambdaworks/sheep-factory/blob/main/docs/guide.md#worker-harnesses) before the first run.

Run the same install command from a newer release to upgrade. The installer validates the staged panel before switching it and keeps a copy of the previous mod. Keep older runtime versions while runs or scheduled agents still reference them. To remove the panel, run `node sheep-factory-VERSION/src/panel/release.ts uninstall` from an extracted release or invoke the same script by its installed path. Uninstall preserves pending work, project settings, history and runtime versions.

## Install from source

Use the same [prerequisites as a release](#install-a-release). Make sure `herdr-app` and `hc` are on your `PATH`. If the checkout is in Desktop, Documents or Downloads, allow Herdr to access that folder when macOS asks. From the Sheep Factory checkout, run `npm ci` followed by `npm run panel:install`.

The installer puts the panel in `mods/sheep-factory` under your [Desktop home](#move-from-the-old-default-directory). The panel uses the Node executable and checkout from installation time. Rerun the installer after moving the checkout or changing Node.

Open **Sheep Factory** from the command palette or toggle it from a terminal with `herdr-app do mod.open '{"name":"sheep-factory"}'`. To remove a source installation, run `npm run panel:uninstall` in the Sheep Factory checkout. Your history and accepted branches stay in place.

## Open a factory from Spaces

With your personal layout active, use the normal install command above or `npm run panel:install` from source. Herdr reloads the current layout. No additional view or layout selection is needed.

The installer recognizes the Spaces and Tabs slots in `machine-monitor` and other personal layouts using `machine-spaces` with `account-tabs`, or `sheet-side` with `sheet-tabs`. It checks copies of both mods and updates only those two references in your layout. It preserves your sidebar sizing, other panels, shortcuts and original mod files. On a fresh install with a built-in or unsupported layout, the installer reports that only the palette panel is available.

Right-click a local Git space without a factory and choose **Add factory…** to open setup in that space. For a project with a factory file, click the sheep to review setup or open the active factory’s Inbox. Clicking the project name still selects the space.

For an active factory, right-click its space and choose **Remove factory…**. The same [removal review](https://github.com/lambdaworks/sheep-factory/blob/main/docs/guide.md#remove-a-factory) is available in **Factory → Settings → Defaults → Danger zone**. Disconnecting leaves project files and the panel installed. The sheep disappears from that space on the next refresh.

The palette overlay remains available in any layout. In Sheep Factory, press **⌘K** and choose **Set up factory** beside a local project to start setup in the current panel. Both paths require a Git checkout with at least one commit. [Review the starter files](https://github.com/lambdaworks/sheep-factory/blob/main/docs/guide.md#set-up-an-unbound-checkout) before creating the factory.

**Factory → Settings → Defaults → Activity & notifications** starts on for new projects. Existing projects keep their previous alert preference. A blue dot means work is running. An amber number counts pending reviews, questions and interventions. A question mark means the factory change count is unavailable. You can still review deliveries in the Inbox. Herdr notifications can include the project and task title. Click a notification to open its review. Closing it leaves the decision pending. Turning this off keeps the launcher and hides activity and alerts. Project counts are a separate preference.

Reinstall after updating your original Spaces or Tabs mods to refresh the managed copies. Reinstalling in another compatible personal layout moves the integration there. Uninstall restores the original references wherever Sheep Factory is still attached and keeps later layout edits. Backups are under `backups/factory-*` in your Herdr Desktop home.

If you installed the earlier standalone Sheep Factory layout, keep Herdr open during the upgrade. The installer backs up and retires the unmodified generated layout. If it is selected, the installer returns to `machine-monitor` when available or Herdr’s default layout otherwise. It stops before replacing a modified copy.

## Move from the old default directory

Install and uninstall use the same Desktop home. `HERDR_APP_HOME` takes precedence, followed by `$XDG_CONFIG_HOME/herdr-app`, then `~/.config/herdr-app`. Use the same settings as the Desktop process.

An earlier checkout installer always used `~/.config/herdr-app` when `HERDR_APP_HOME` was unset. If you now use a different Desktop home, install or upgrade there first and confirm Sheep Factory opens. To retire the old copy, target its home explicitly with the release uninstaller:

```sh
HERDR_APP_HOME="$HOME/.config/herdr-app" node sheep-factory-VERSION/src/panel/release.ts uninstall
```

The uninstaller moves the old Sheep Factory mod to that Desktop home's backup directory. Use this step only if you no longer use the old copy.

## Use a remote runner

Add the runner to Herdr Desktop over SSH. The Factory picker uses Desktop Core’s saved SSH machines. Each runner also needs a dedicated Factory bridge alias, a matching checkout and factory revision, and a destination project grant. Registering a machine in Herdr does not grant Factory access.

Install the release on the destination with `node sheep-factory-VERSION/src/panel/release.ts install-runner`. Use the absolute CLI path it prints when running `node "$cli" remote grant manage` from the runner checkout. Use a dedicated SSH key restricted to the Factory bridge with forwarding and terminal allocation disabled. The bridge runs the installed CLI’s `remote serve-machine` command under the runner account with a private, absolute `SHEEP_FACTORY_HOME`. In Desktop, open **Machines → Configure a Herdr runner** and enter the bridge alias, checkout path, project ID and enrollment identity. Use a Mac with the required [worker sign-ins](https://github.com/lambdaworks/sheep-factory/blob/main/docs/guide.md#worker-harnesses) for model runs. The [Linux runner](https://github.com/lambdaworks/sheep-factory/blob/main/docs/operations.md#configure-project-runners-in-desktop) only supports offline testing.

If a runner was configured using the old TUI machine list, add the same SSH machine to Desktop and reopen **Configure a Herdr runner**. Select the Desktop machine and enter the existing runner name, checkout, Factory bridge alias, destination project and enrollment identity. A successful check rebinds the mapping while retaining its queue history.

## Prepare a release

Run `npm ci`, `npm run verify`, `npm run test:live` and `npm run test:desktop`. The Desktop suite uses a disposable app home. The Gallery preview, `gallery/preview.png`, is a designed 1920 by 1200 image built around `docs/images/readme-preview.png`. Update it by hand when the workflow editor changes. To capture a plain panel screenshot with synthetic data, run the first command in a graphical macOS session. Then build the release:

```sh
SHEEP_FACTORY_RELEASE_PREVIEW="$PWD/artifacts/panel.png" node --test test/live/panel-desktop.ts
npm run release:herdr -- 0.1.0-rc.1
```

Commit the reviewed code and preview before building. The builder packages files from the checked-out commit and writes the checksummed archive and a separate `gallery/sheep-factory/` folder under `artifacts/releases/VERSION/`. The archive includes the locked production dependencies. Test it using the install instructions above from outside the source tree. Verify a worker run in a fresh checkout, then test an upgrade and uninstall while keeping the same Factory state. Check Desktop runner discovery with a saved SSH machine before advertising remote support.

For public distribution, LambdaWorks must approve the code, license and third-party notices. Review the source history before changing repository visibility. A separate public distribution repository can start with the approved archive and Gallery folder. Publish the archive and checksum together, put the generated Gallery folder on the default branch and add the `herdr-mod` topic. The Gallery lists community mods.
