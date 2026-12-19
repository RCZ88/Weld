"""StudioStorage, assembled from focused mixins.

One class, split across files so each concern can be edited on its own:
base (db/settings/bootstrap), compile, intake, projects, textures,
artdir (palettes/locks), meta (plans/animation), exports, backups
(backup/restore/disk-recovery) and scopes (scoped defaults, scenes).
"""

from studio.storage.base import StorageBase
from studio.storage.clipboard import ClipboardMixin
from studio.storage.compile import CompileMixin
from studio.storage.intake import IntakeMixin
from studio.storage.projects import ProjectMixin
from studio.storage.textures import TextureMixin
from studio.storage.artdir import ArtDirMixin
from studio.storage.meta import MetaMixin
from studio.storage.exports import ExportMixin
from studio.storage.scopes import SceneMixin, ScopeMixin
from studio.storage.backup import BackupMixin
from studio.storage.autolog import AutoLogMixin
from studio.storage.sessions import SessionsMixin
from studio.storage.worlds import WorldMixin
from studio.storage.cleanup import CleanupMixin
from studio.storage.library import LibraryMixin
from studio.storage.vcs import VCSMixin
from studio.storage.resize import ResizeMixin
from studio.storage.parts import PartsMixin
from studio.storage.scopebatch import ScopeBatchMixin
from studio.storage.actions import ActionLedgerMixin
from studio.storage.uistate import UiStateMixin


class StudioStorage(StorageBase, CompileMixin, IntakeMixin, ProjectMixin,
                    TextureMixin, ArtDirMixin, MetaMixin, ExportMixin,
                    ScopeMixin, SceneMixin, BackupMixin, ClipboardMixin,
                    AutoLogMixin, SessionsMixin, WorldMixin, CleanupMixin,
                    LibraryMixin, VCSMixin, ResizeMixin, PartsMixin,
                    ScopeBatchMixin, ActionLedgerMixin, UiStateMixin):
    """SQLite + Disk Artifact Storage Engine for DesignBridge Studio v2."""

    pass
