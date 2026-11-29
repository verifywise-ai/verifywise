import { useState, type SyntheticEvent } from "react";
import TabPanel from "@mui/lab/TabPanel";
import TabContext from "@mui/lab/TabContext";
import { useNavigate, useParams } from "react-router";
import { Settings } from "lucide-react";
import TabBar, { TabItem } from "../../../components/TabBar";
import { PageHeaderExtended } from "../../../components/Layout/PageHeaderExtended";
import Profile from "../../SettingsPage/Profile";
import Password from "../../SettingsPage/Password";
import Monitoring from "./Monitoring";
import SuperAdmins from "./SuperAdmins";
import ApiKeys from "../../SettingsPage/ApiKeys";
import McpConnect from "../../SettingsPage/McpConnect";
import LicenseSettings from "../../../components/LicenseSettings";

export default function SuperAdminSettings() {
  const navigate = useNavigate();
  const { tab } = useParams<{ tab?: string }>();
  const [activeTab, setActiveTab] = useState(tab || "profile");

  const breadcrumbItems = [
    {
      label: "Settings",
      icon: <Settings size={14} />,
      ...(tab ? { path: "/super-admin/settings" } : {}),
    },
    ...(tab ? [{ label: tab.charAt(0).toUpperCase() + tab.slice(1) }] : []),
  ];

  const handleTabChange = (_: SyntheticEvent, newValue: string) => {
    setActiveTab(newValue);
    if (newValue === "profile") navigate("/super-admin/settings");
    else navigate(`/super-admin/settings/${newValue}`);
  };

  return (
    <PageHeaderExtended
      title="Settings"
      description="Manage your super admin profile and security."
      breadcrumbItems={breadcrumbItems}
    >
      <TabContext value={activeTab}>
        <TabBar
          tabs={[
            {
              label: "Profile",
              value: "profile",
              icon: "User" as TabItem["icon"],
              tooltip: "Your name, email and personal details",
            },
            {
              label: "Password",
              value: "password",
              icon: "Lock" as TabItem["icon"],
              tooltip: "Update your account password",
            },
            {
              label: "Monitoring",
              value: "monitoring",
              icon: "Activity" as TabItem["icon"],
              tooltip: "Send logs and metrics to a central observability stack",
            },
            {
              label: "Super Admins",
              value: "super-admins",
              icon: "Crown" as TabItem["icon"],
              tooltip: "Elect other users as Super Admins",
            },
            {
              label: "MCP",
              value: "mcp",
              icon: "Bot" as TabItem["icon"],
              tooltip: "Connect Claude Code to this deployment",
            },
            {
              label: "API keys",
              value: "api-keys",
              icon: "KeyRound" as TabItem["icon"],
              tooltip: "Create API tokens for the super admin API",
            },
            {
              label: "License",
              value: "license",
              icon: "ShieldCheck" as TabItem["icon"],
              tooltip: "Add the license file for this self-hosted deployment",
            },
          ]}
          activeTab={activeTab}
          onChange={handleTabChange}
        />

        <TabPanel sx={{ p: 0 }} value="profile">
          <Profile />
        </TabPanel>

        <TabPanel sx={{ p: 0 }} value="password">
          <Password />
        </TabPanel>

        <TabPanel sx={{ p: 0 }} value="monitoring">
          <Monitoring />
        </TabPanel>

        <TabPanel sx={{ p: 0 }} value="super-admins">
          <SuperAdmins />
        </TabPanel>

        <TabPanel sx={{ p: 0 }} value="mcp">
          <McpConnect />
        </TabPanel>

        <TabPanel sx={{ p: 0 }} value="api-keys">
          <ApiKeys showLlmKeys={false} />
        </TabPanel>

        <TabPanel sx={{ p: 0 }} value="license">
          <LicenseSettings />
        </TabPanel>
      </TabContext>
    </PageHeaderExtended>
  );
}
