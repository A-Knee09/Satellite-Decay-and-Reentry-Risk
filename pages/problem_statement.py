import streamlit as st

st.title("Problem Statement", text_alignment="left")
st.divider()
st.markdown("""

        ## 🛰️ What is a satellite decay?
        A satellite decay refers to the point at which an object in orbit can no longer maintain a stable path around Earth and begins its final descent back into the atmosphere. This usually ends in atmospheric re-entry, where the object burns up partially or completely.

        Decay is not an anomaly — it is an expected outcome of orbital life. Objects in space are constantly losing energy due to subtle forces like atmospheric drag, gravitational effects, and orbital perturbations. Once an object drops below a certain altitude, this process accelerates and re-entry becomes inevitable.

        A decay event marks the end of an object’s presence in orbit. Whether it is a functioning satellite being intentionally deorbited, an old rocket body, or debris from a past mission, each decay represents one object exiting the orbital environment.

        """)
left_col, center_col, right_col = st.columns([1, 6, 1])
with center_col:
    st.video("pages/assets/orbital-debris.mp4", width=900)
    st.caption(
        "Above are the graphics generated from different observation points, as of January 1, 2019. Approximately 95% of the objects in this illustration are orbital debris, i.e., not functional satellites. Source : ARES NASA ORBITAL DEBRIS PROGRAM OFFICE"
    )

st.markdown("""
## Why do satellite decays occur?
Satellite decays happen for a few main reasons:
- Atmospheric drag, especially in low Earth orbit (LEO), slowly pulls objects downward.
- Short mission lifetimes, common in modern satellites, lead to intentional deorbiting.
- Orbital congestion, which increases the chance of fragmentation and secondary debris.
- Design and policy choices, such as post-mission disposal requirements.

Not all decays are accidental. Many modern satellites are deliberately deorbited to reduce long-term debris risk. However, a high decay rate still reflects how intensely an orbit is being used.

## Why orbit matters
Decay behavior is strongly tied to orbital regime.

- Low Earth Orbit (LEO) objects decay quickly due to atmospheric drag.
- Medium Earth Orbit (MEO) objects tend to survive longer.
- Geostationary Orbit (GEO) objects rarely decay and are usually moved to graveyard orbits instead.

Because of this, decay data is not evenly distributed across space. A rise in decay events often signals increased activity in specific altitude bands, especially congested LEO regions.

This project does not model orbital physics in depth, but it uses orbital parameters to connect decay patterns with where satellites operate.

## Why analyze satellite decays now?
Over the last decade, space activity has shifted dramatically. Large satellite constellations, smaller spacecraft, and shorter operational lifetimes have changed how often objects enter and leave orbit.

Looking only at launch numbers does not capture this change. Decay events provide a clearer picture of how fast objects cycle through orbit, how much material is being introduced and removed, and whether recent activity represents a temporary surge or a long-term structural shift.

Despite the importance of this data, long-term decay trends are rarely explored in an accessible, unified way.

## What this project aims to do
Rather than focusing on individual satellites or isolated events, this project looks at satellite decays as a system-level signal. By examining how often objects leave orbit, where they come from, and how long they survive, we can better understand how Earth’s orbital environment is being used — and stressed — over time.

This analysis brings together 25 years (1999–2024) of decay data to explore:

- how decay activity has evolved across different time periods
- how modern space activity compares to earlier decades
- how orbit type and object classification influence lifetime
- how different countries contribute to overall decay activity

The outcome is an interactive dashboard that allows users to explore these patterns directly. Instead of static numbers, the goal is to provide context — showing how today’s high decay rates fit into the broader story of changing space operations.
    """)
