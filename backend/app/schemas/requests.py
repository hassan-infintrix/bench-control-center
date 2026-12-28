from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field


class PathBody(BaseModel):
    path: str


class DiscoverBody(BaseModel):
    directories: Optional[list[str]] = None


class InitialApp(BaseModel):
    url: str
    branch: Optional[str] = None


class CreateBenchBody(BaseModel):
    name: str
    parent_dir: str
    frappe_branch: str = "version-16"
    python: Optional[str] = None
    apps: list[InitialApp] = Field(default_factory=list)
    skip_assets: bool = False
    dev_mode: bool = False


class CreateSiteBody(BaseModel):
    site_name: str
    db_type: Literal["mariadb", "postgres", "sqlite"] = "mariadb"
    db_name: Optional[str] = None
    db_host: Optional[str] = None
    db_port: Optional[int] = Field(default=None, ge=1, le=65535)
    db_root_username: Optional[str] = None
    db_root_password: Optional[str] = Field(default=None, repr=False)
    remember_db_root_password: bool = False
    admin_password: str = Field(repr=False)
    install_apps: list[str] = Field(default_factory=list)
    set_default: bool = False


class MigrateBody(BaseModel):
    skip_failing: bool = False


class BackupBody(BaseModel):
    with_files: bool = False


class RestoreBody(BaseModel):
    backup_id: str
    confirm_site_name: str
    confirm_overwrite: bool = False
    backup_first: bool = True
    with_files: bool = False
    force: bool = False
    db_root_username: Optional[str] = None
    db_root_password: Optional[str] = Field(default=None, repr=False)


class DeleteSiteBody(BaseModel):
    confirm_site_name: str
    db_root_username: Optional[str] = None
    db_root_password: Optional[str] = Field(default=None, repr=False)
    no_backup: bool = False


class VerifySourceBody(BaseModel):
    source: str
    branch: Optional[str] = None


class GetAppBody(BaseModel):
    source: str
    branch: Optional[str] = None
    overwrite: bool = False
    skip_assets: bool = False
    soft_link: bool = False
    resolve_deps: bool = False


class InstallAppBody(BaseModel):
    site: str
    app: str


class UninstallAppBody(BaseModel):
    site: str
    app: str
    confirm_app_name: str = ""
    dry_run: bool = False
    no_backup: bool = False


class BuildBody(BaseModel):
    app: Optional[str] = None
