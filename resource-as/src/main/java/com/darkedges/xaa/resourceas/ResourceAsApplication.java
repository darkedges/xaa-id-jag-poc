package com.darkedges.xaa.resourceas;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

@SpringBootApplication
@ConfigurationPropertiesScan
public class ResourceAsApplication {

    public static void main(String[] args) {
        SpringApplication.run(ResourceAsApplication.class, args);
    }
}
