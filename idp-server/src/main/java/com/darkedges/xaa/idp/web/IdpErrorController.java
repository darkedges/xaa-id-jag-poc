package com.darkedges.xaa.idp.web;

import jakarta.servlet.RequestDispatcher;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.boot.webmvc.error.ErrorController;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.RequestMapping;

import java.io.PrintWriter;
import java.io.StringWriter;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;

/**
 * Renders error details in the IdenX-branded error.html Thymeleaf template.
 * Exposes status code, error message, request path, exception class, and
 * stack trace so that problems are visible in the browser during development.
 */
@Controller
public class IdpErrorController implements ErrorController {

    private static final DateTimeFormatter FMT =
            DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss 'UTC'").withZone(ZoneOffset.UTC);

    @RequestMapping("/error")
    public String handleError(HttpServletRequest request, Model model) {

        Object statusAttr = request.getAttribute(RequestDispatcher.ERROR_STATUS_CODE);
        int status = 500;
        if (statusAttr != null) {
            status = Integer.parseInt(statusAttr.toString());
        }

        HttpStatus httpStatus = HttpStatus.resolve(status);
        String errorLabel = (httpStatus != null) ? httpStatus.getReasonPhrase() : "Error";

        model.addAttribute("status", status);
        model.addAttribute("error", errorLabel);
        model.addAttribute("timestamp", FMT.format(Instant.now()));

        // Request path that triggered the error
        Object path = request.getAttribute(RequestDispatcher.ERROR_REQUEST_URI);
        if (path != null) {
            model.addAttribute("path", path.toString());
        }

        // Exception details (present when spring.mvc.dispatch-exception-to-error=true, default in Boot)
        Throwable ex = (Throwable) request.getAttribute(RequestDispatcher.ERROR_EXCEPTION);
        if (ex == null) {
            // Fallback: message attribute set by the container
            Object msg = request.getAttribute(RequestDispatcher.ERROR_MESSAGE);
            model.addAttribute("message", msg != null ? msg.toString() : "An unexpected error occurred.");
        } else {
            model.addAttribute("message", ex.getMessage() != null ? ex.getMessage() : ex.getClass().getSimpleName());
            model.addAttribute("exception", ex.getClass().getName());

            // Full stack trace
            StringWriter sw = new StringWriter();
            ex.printStackTrace(new PrintWriter(sw));
            model.addAttribute("trace", sw.toString());
        }

        return "error";
    }
}
