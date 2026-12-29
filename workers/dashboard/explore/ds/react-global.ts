// The design system's bundle reads React and ReactDOM from the window. Imported before it.
import * as React from "react";
import * as ReactDOM from "react-dom";

Object.assign(window, { React, ReactDOM });
