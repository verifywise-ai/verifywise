import React from "react";
import { Box } from "@mui/material";
import SsoDomainsSection from "./SsoDomainsSection";
import SsoConfigTab from "./SsoConfigTab";
import OidcConfigSection from "./OidcConfigSection";

const EntraIdConfig: React.FC = () => {
  return (
    <Box
      sx={{
        position: "relative",
        mt: 3,
        width: { xs: "90%", md: "70%" },
      }}
    >
      <SsoDomainsSection />
      <SsoConfigTab />
      <OidcConfigSection />
    </Box>
  );
};

export default EntraIdConfig;
